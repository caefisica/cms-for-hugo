import { hashContent, parseExportManifest, type OutputFile } from "@cms-for-hugo/hugo";
import type { CmsStore } from "./store.js";
import { ExternalEditConflict, assertKnownRemovals, materializeStore, assertManifestUnchanged, MANIFEST_PATH, staleOutputPaths } from "./export-plan.js";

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
	if (!response.ok) throw new Error(`GitHub ${init?.method ?? "GET"} ${path} failed with ${response.status}: ${await response.text()}`);
	return (await response.json()) as T;
}

async function refForBranch(options: GitHubApiPublishOptions, branch: string): Promise<GitHubRef | null> {
	const response = await githubResponse(options, `/git/ref/heads/${branch}`);
	if (response.status === 404) return null;
	if (!response.ok) throw new Error(`GitHub branch read failed with ${response.status}: ${await response.text()}`);
	return (await response.json()) as GitHubRef;
}

export async function siteSnapshot(options: GitHubApiPublishOptions) {
	validateTarget(options.repo, options.branch);
	const ref = await refForBranch(options, options.branch);
	if (!ref) throw new Error("Hugo branch does not exist");
	const commit = ref.object.sha;
	return {
		commit,
		async archive() {
			const response = await githubResponse(options, "/tarball/" + commit, { redirect: "manual" });
			const location = new URL(response.headers.get("location") ?? "about:blank");
			if (response.status !== 302 || location.origin !== "https://codeload.github.com")
				throw new Error("GitHub archive unavailable");
			const archive = await fetch(location, { redirect: "error" });
			if (!archive.ok || !archive.body) throw new Error("GitHub archive download failed");
			return archive.body;
		},
	};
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

export async function publishFilesToGitHub(store: CmsStore, options: GitHubApiPublishOptions): Promise<GitHubApiPublishResult> {
	const files = materializeStore(store);
	validateTarget(options.repo, options.branch);
	const branchSha = await ensureBranch(options);
	const manifestBytes = await readGitHubFile(options, MANIFEST_PATH);
	const previousManifest = manifestBytes ? parseExportManifest(decoder.decode(manifestBytes)) : null;
	if (previousManifest) {
		assertManifestUnchanged(previousManifest, await readManagedFiles(options, Object.keys(previousManifest.files)));
	}

	const deletedPaths = staleOutputPaths(previousManifest, files);
	assertKnownRemovals(store, deletedPaths);
	for (const file of files) {
		if (file.path === MANIFEST_PATH || previousManifest?.files[file.path]) continue;
		const existing = await readGitHubFile(options, file.path);
		if (existing && hashContent(existing) !== hashContent(file.content)) throw new ExternalEditConflict([file.path], []);
	}
	const changedContentFiles = files.filter(
		(file) => file.path !== MANIFEST_PATH && previousManifest?.files[file.path] !== hashContent(file.content),
	);
	if (changedContentFiles.length === 0 && deletedPaths.length === 0) {
		return { repo: options.repo, branch: options.branch, commit: null, files: files.map((file) => file.path), changed: false };
	}
	const changedFiles = files.filter((file) => file.path === MANIFEST_PATH || changedContentFiles.includes(file));

	const tree: Array<Record<string, unknown>> = [];
	for (const file of changedFiles) {
		tree.push({ path: file.path, mode: "100644", type: "blob", sha: await createBlob(options, file) });
	}
	for (const path of deletedPaths) {
		tree.push({ path, mode: "100644", type: "blob", sha: null });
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

	return { repo: options.repo, branch: options.branch, commit: commit.sha, files: files.map((file) => file.path), changed: true };
}
