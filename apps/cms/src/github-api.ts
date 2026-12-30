import { hashContent, parseExportManifest, type OutputFile } from "@cms-for-hugo/hugo";
import type { CmsStore } from "./store.js";
import { parameters } from "./metadata.js";
import {
	ExternalEditConflict,
	assertKnownRemovals,
	materializeStore,
	assertManifestUnchanged,
	MANIFEST_PATH,
	staleOutputPaths,
	validFilePath,
	validPagePath,
} from "./export-plan.js";

export interface GitHubApiPublishOptions {
	repo: string;
	branch: string;
	baseBranch?: string;
	token: string;
	authorName?: string;
	authorEmail?: string;
}

export interface GitHubApiPublishResult {
	repo: string;
	branch: string;
	commit: string | null;
	files: string[];
	changed: boolean;
}

interface GitHubRef {
	object: { sha: string };
}

interface GitHubCommit {
	sha: string;
	tree: { sha: string };
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function encodePath(path: string): string {
	return path.split("/").map(encodeURIComponent).join("/");
}

function fileBytes(content: string | Uint8Array): Uint8Array {
	return typeof content === "string" ? encoder.encode(content) : content;
}

function bytesToBase64(bytes: Uint8Array): string {
	let binary = "";
	for (let offset = 0; offset < bytes.length; offset += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
	}
	return btoa(binary);
}

function validateTarget(repo: string, branch: string): void {
	if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`Invalid GitHub repository ${repo}`);
	if (!/^\w[\w./-]*$/.test(branch)) throw new Error(`Invalid GitHub branch ${branch}`);
}

async function githubResponse(options: GitHubApiPublishOptions, path: string, init?: RequestInit): Promise<Response> {
	const response = await fetch(`https://api.github.com/repos/${options.repo}${path}`, {
		...init,
		headers: {
			accept: "application/vnd.github+json",
			authorization: `Bearer ${options.token}`,
			"user-agent": "cms-for-hugo",
			"x-github-api-version": "2022-11-28",
			...(init?.headers ?? {}),
		},
	});
	return response;
}

async function githubJson<T>(options: GitHubApiPublishOptions, path: string, init?: RequestInit): Promise<T> {
	const response = await githubResponse(options, path, init);
	if (!response.ok)
		throw new Error(`GitHub ${init?.method ?? "GET"} ${path} failed with ${response.status}: ${await response.text()}`);
	return (await response.json()) as T;
}

async function refForBranch(options: GitHubApiPublishOptions, branch: string): Promise<GitHubRef | null> {
	const response = await githubResponse(options, `/git/ref/heads/${branch}`);
	if (response.status === 404) return null;
	if (!response.ok) throw new Error(`GitHub branch read failed with ${response.status}: ${await response.text()}`);
	return (await response.json()) as GitHubRef;
}

export async function currentCommit(options: GitHubApiPublishOptions) {
	validateTarget(options.repo, options.branch);
	return (await refForBranch(options, options.branch))?.object.sha;
}

/** Starts the site's staging workflow. Its log is public, so the payload holds only the stage's ID. */
export async function startStageBuild(options: GitHubApiPublishOptions, stage: string) {
	const response = await githubResponse(options, "/dispatches", {
		method: "POST",
		body: JSON.stringify({ event_type: "cms-stage", client_payload: { stage } }),
	});
	if (!response.ok) throw new Error("GitHub did not start the staging build (status " + response.status + ").");
}

interface ChangedFile {
	filename: string;
	previous_filename?: string;
	status: string;
}

export async function readChanges(options: GitHubApiPublishOptions, base: string, head: string) {
	const comparison = await githubJson<{ status: string; files: ChangedFile[] }>(
		options,
		"/compare/" + base + "..." + head,
	);
	if (comparison.status !== "ahead" || comparison.files.length >= 300) {
		throw new Error("Git history changed or the comparison may be incomplete. Refresh the Hugo inventory.");
	}

	const changes = new Map<string, string | null>();
	for (const file of comparison.files) {
		if (file.previous_filename && validPagePath(file.previous_filename)) changes.set(file.previous_filename, null);
	}
	for (const file of comparison.files) {
		if (!validPagePath(file.filename)) continue;
		if (file.status === "removed") {
			changes.set(file.filename, null);
			continue;
		}
		const bytes = await readGitHubFile({ ...options, branch: head }, file.filename);
		if (!bytes) throw new Error("Could not read " + file.filename + " at the selected commit.");
		changes.set(file.filename, new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes));
	}
	return changes;
}

interface TreeEntry {
	path: string;
	mode: string;
	sha: string;
}

/** The path and Git ID of each file under content/ that is not a page. */
export async function readSiteFiles(options: GitHubApiPublishOptions, commit: string) {
	const { tree, truncated } = await githubJson<{ tree: TreeEntry[]; truncated: boolean }>(
		options,
		"/git/trees/" + commit + "?recursive=1",
	);
	if (truncated) throw new Error("This repository has too many files for GitHub to list.");
	const files = tree.filter(({ path, mode }) => mode.startsWith("100") && validFilePath(path));
	return new Map(files.map(({ path, sha }) => [path, sha]));
}

async function ensureBranch(options: GitHubApiPublishOptions): Promise<string> {
	const existing = await refForBranch(options, options.branch);
	if (existing) return existing.object.sha;

	let baseBranch = options.baseBranch;
	if (!baseBranch) {
		const repository = await githubJson<{ default_branch: string }>(options, "");
		baseBranch = repository.default_branch;
	}
	const base = await refForBranch(options, baseBranch);
	if (!base) throw new Error(`GitHub base branch ${baseBranch} does not exist`);
	await githubJson(options, "/git/refs", {
		method: "POST",
		body: JSON.stringify({ ref: `refs/heads/${options.branch}`, sha: base.object.sha }),
	});
	return base.object.sha;
}

async function readGitHubFile(options: GitHubApiPublishOptions, path: string): Promise<Uint8Array | null> {
	const query = new URLSearchParams({ ref: options.branch });
	const response = await githubResponse(options, `/contents/${encodePath(path)}?${query}`, {
		headers: { accept: "application/vnd.github.raw+json" },
	});
	if (response.status === 404) return null;
	if (!response.ok) throw new Error(`GitHub read of ${path} failed with ${response.status}: ${await response.text()}`);
	return new Uint8Array(await response.arrayBuffer());
}

async function readManagedFiles(options: GitHubApiPublishOptions, paths: string[]): Promise<Map<string, Uint8Array>> {
	const files = new Map<string, Uint8Array>();
	for (const path of paths) {
		const content = await readGitHubFile(options, path);
		if (content !== null) files.set(path, content);
	}
	return files;
}

async function createBlob(options: GitHubApiPublishOptions, file: OutputFile): Promise<string> {
	const blob = await githubJson<{ sha: string }>(options, "/git/blobs", {
		method: "POST",
		body: JSON.stringify({ content: bytesToBase64(fileBytes(file.content)), encoding: "base64" }),
	});
	return blob.sha;
}

export async function publishFilesToGitHub(
	store: CmsStore,
	options: GitHubApiPublishOptions,
): Promise<GitHubApiPublishResult> {
	const files = materializeStore(store);
	validateTarget(options.repo, options.branch);
	const target = options.repo + ":" + options.branch;
	const synced = store.head(target);
	const branchSha = synced ? await currentCommit(options) : await ensureBranch(options);
	if (!branchSha || (synced && synced !== branchSha)) throw new Error("Sync Git changes before publishing.");
	const manifestBytes = await readGitHubFile(options, MANIFEST_PATH);
	const previousManifest = manifestBytes ? parseExportManifest(decoder.decode(manifestBytes)) : null;
	const baseline = previousManifest ?? { version: 1 as const, mappingVersion: 1, files: {} as Record<string, string> };
	const verify = new Set(Object.keys(baseline.files));
	if (synced) {
		for (const { path, hash } of store.gitPages()) {
			verify.delete(path);
			if (hash === null) delete baseline.files[path];
			else baseline.files[path] = hash;
		}
	}
	if (verify.size) {
		const files = Object.fromEntries([...verify].map((path) => [path, baseline.files[path]]));
		assertManifestUnchanged({ ...baseline, files }, await readManagedFiles(options, [...verify]));
	}

	const deletedPaths = staleOutputPaths(baseline, files);
	assertKnownRemovals(store, deletedPaths);
	const siteFiles = new Map(synced ? store.gitFiles().map(({ path, sha }) => [path, sha]) : []);
	for (const file of files) {
		if (file.path === MANIFEST_PATH || baseline.files[file.path]) continue;
		// The branch is still at the synced commit, so the editor chose to replace this file.
		if (siteFiles.has(file.path)) continue;
		const existing = await readGitHubFile(options, file.path);
		if (existing && hashContent(existing) !== hashContent(file.content))
			throw new ExternalEditConflict([file.path], []);
	}
	const changedContentFiles = files.filter(
		(file) => file.path !== MANIFEST_PATH && baseline.files[file.path] !== hashContent(file.content),
	);
	if (changedContentFiles.length === 0 && deletedPaths.length === 0) {
		return {
			repo: options.repo,
			branch: options.branch,
			commit: null,
			files: files.map((file) => file.path),
			changed: false,
		};
	}
	const changedFiles = files.filter((file) => file.path === MANIFEST_PATH || changedContentFiles.includes(file));
	const changes = new Map<string, string | null>();
	if (synced) {
		for (const file of changedContentFiles) {
			if (!validPagePath(file.path) || typeof file.content !== "string") continue;
			JSON.stringify(parameters(file.content));
			changes.set(file.path, file.content);
		}
		for (const path of deletedPaths) if (validPagePath(path)) changes.set(path, null);
	}

	const tree: Array<Record<string, unknown>> = [];
	for (const file of changedFiles) {
		const sha = await createBlob(options, file);
		tree.push({ path: file.path, mode: "100644", type: "blob", sha });
		if (validFilePath(file.path)) siteFiles.set(file.path, sha);
	}
	for (const path of deletedPaths) {
		tree.push({ path, mode: "100644", type: "blob", sha: null });
		siteFiles.delete(path);
	}

	const branchCommit = await githubJson<GitHubCommit>(options, `/git/commits/${branchSha}`);
	const nextTree = await githubJson<{ sha: string }>(options, "/git/trees", {
		method: "POST",
		body: JSON.stringify({ base_tree: branchCommit.tree.sha, tree }),
	});
	const commit = await githubJson<GitHubCommit>(options, "/git/commits", {
		method: "POST",
		body: JSON.stringify({
			message: "publish Hugo content",
			tree: nextTree.sha,
			parents: [branchSha],
			author: {
				name: options.authorName ?? "CMS for Hugo",
				email: options.authorEmail ?? "cms-for-hugo@localhost",
			},
		}),
	});
	await githubJson(options, `/git/refs/heads/${options.branch}`, {
		method: "PATCH",
		body: JSON.stringify({ sha: commit.sha, force: false }),
	});

	if (synced) {
		store.sync(target, synced, commit.sha, changes);
		store.setGitFiles(siteFiles);
	}
	return {
		repo: options.repo,
		branch: options.branch,
		commit: commit.sha,
		files: files.map((file) => file.path),
		changed: true,
	};
}
