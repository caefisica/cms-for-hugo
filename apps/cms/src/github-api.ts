import { isSiteFile, validPagePath } from "./export-plan.js";
import type { FileChange } from "./publication-plan.js";

export interface GitHubApiOptions {
	repo: string;
	branch: string;
	token: string;
	/** Whom Git names as the committer: the CMS or its bot. */
	committer?: Signature;
}

/** How a commit names someone. */
export interface Signature {
	name: string;
	email: string;
}

/** The connected repository, on the branch that the site deploys from. */
export interface GitHubSite {
	/** Names the repository and branch in the store. */
	target: string;
	head(): Promise<string | undefined>;
	/** The path and Git ID of every regular file in a commit. */
	files(commit: string): Promise<Map<string, string>>;
	/** Whether a commit contains another one, which may be the same. */
	includes(commit: string, ancestor: string): Promise<boolean>;
	/** Adds one commit to the branch. Fails if the branch has moved past the parent. */
	commit(input: CommitInput): Promise<{ commit: string; files: Map<string, string | null> }>;
	/** The content of a file, by its Git ID. */
	read(sha: string): Promise<ReadableStream>;
	/** Starts the site's staging workflow. */
	startStage(stage: string): Promise<void>;
	/** Finds a person's account. Undefined for an unknown name, an organization or a bot. */
	user(login: string): Promise<{ id: number; login: string } | undefined>;
}

export interface CommitInput {
	parent: string;
	message: string;
	/** The person behind the change. Without one, the committer is also the author. */
	author?: Signature;
	files: FileChange[];
	/** Reads an upload's content when it is its turn to be sent. */
	upload(id: string): Uint8Array;
}

/** The branch is not at the commit that the CMS knows. */
export class SiteChangedError extends Error {
	constructor() {
		super("The site changed on GitHub. Sync Git changes, then try again.");
		this.name = "SiteChangedError";
	}
}

const DEFAULT_COMMITTER: Signature = { name: "CMS for Hugo", email: "cms-for-hugo@localhost" };

/** Reads "Name <email>", the form that Git uses. */
export function parseSignature(value: string): Signature {
	const [, name, email] = /^([^<>\p{Cc}]+) <([^<>\s@]+@[^<>\s@]+)>$/u.exec(value.trim()) ?? [];
	if (!name) throw new Error('Write the committer as "Name <email>".');
	return { name, email };
}

export function githubSite(options: GitHubApiOptions): GitHubSite {
	validateTarget(options);
	return {
		target: targetName(options),
		head: () => currentCommit(options),
		files: (commit) => readTree(options, commit),
		includes: (commit, ancestor) => includesCommit(options, commit, ancestor),
		commit: (input) => commitFiles(options, input),
		read: (sha) => readBlob(options, sha),
		startStage: (stage) => startStageBuild(options, stage),
		user: (login) => findUser(options, login),
	};
}

export function targetName({ repo, branch }: GitHubApiOptions) {
	return repo + ":" + branch;
}

function validateTarget({ repo, branch }: GitHubApiOptions) {
	if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Invalid GitHub repository " + repo);
	if (!/^\w[\w./-]*$/.test(branch)) throw new Error("Invalid GitHub branch " + branch);
}

function githubResponse(options: GitHubApiOptions, path: string, init?: RequestInit) {
	return request(options.token, "/repos/" + options.repo + path, init);
}

async function findUser({ token }: GitHubApiOptions, login: string) {
	if (!/^[a-z\d][a-z\d-]{0,38}$/i.test(login)) return;
	const response = await request(token, "/users/" + login);
	if (response.status === 404) return;
	if (!response.ok) throw new Error(`GitHub could not look up ${login}: ${response.status}`);
	const user = (await response.json()) as { id: number; login: string; type: string };
	return user.type === "User" ? { id: user.id, login: user.login } : undefined;
}

function request(token: string, path: string, init?: RequestInit) {
	return fetch("https://api.github.com" + path, {
		...init,
		headers: {
			accept: "application/vnd.github+json",
			authorization: "Bearer " + token,
			"user-agent": "cms-for-hugo",
			"x-github-api-version": "2022-11-28",
			...init?.headers,
		},
	});
}

async function githubJson<T>(options: GitHubApiOptions, path: string, init?: RequestInit) {
	const response = await githubResponse(options, path, init);
	if (!response.ok)
		throw new Error(`GitHub ${init?.method ?? "GET"} ${path} failed with ${response.status}: ${await response.text()}`);
	return (await response.json()) as T;
}

function post<T>(options: GitHubApiOptions, path: string, body: unknown) {
	return githubJson<T>(options, path, { method: "POST", body: JSON.stringify(body) });
}

export async function currentCommit(options: GitHubApiOptions) {
	validateTarget(options);
	const response = await githubResponse(options, "/git/ref/heads/" + options.branch);
	if (response.status === 404) return;
	if (!response.ok) throw new Error(`GitHub branch read failed with ${response.status}: ${await response.text()}`);
	const ref = (await response.json()) as { object: { sha: string } };
	return ref.object.sha;
}

/** The workflow's log is public, so the payload holds only the stage's ID. */
async function startStageBuild(options: GitHubApiOptions, stage: string) {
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

export async function readChanges(options: GitHubApiOptions, base: string, head: string) {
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
		changes.set(file.filename, file.status === "removed" ? null : await readPage(options, file.filename, head));
	}
	return changes;
}

async function readPage(options: GitHubApiOptions, path: string, commit: string) {
	const encodedPath = path.split("/").map(encodeURIComponent).join("/");
	const response = await githubResponse(options, `/contents/${encodedPath}?ref=${commit}`, {
		headers: { accept: "application/vnd.github.raw+json" },
	});
	if (!response.ok) throw new Error(`GitHub read of ${path} failed with ${response.status}: ${await response.text()}`);
	return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await response.arrayBuffer());
}

async function includesCommit(options: GitHubApiOptions, commit: string, ancestor: string) {
	if (commit === ancestor) return true;
	const { status } = await githubJson<{ status: string }>(options, `/compare/${ancestor}...${commit}?per_page=1`);
	return status === "ahead";
}

interface TreeEntry {
	path: string;
	mode: string;
	sha: string;
}

async function readTree(options: GitHubApiOptions, commit: string) {
	const { tree, truncated } = await githubJson<{ tree: TreeEntry[]; truncated: boolean }>(
		options,
		"/git/trees/" + commit + "?recursive=1",
	);
	if (truncated) throw new Error("This repository has too many files for GitHub to list.");
	const files = tree.filter(({ mode }) => mode.startsWith("100"));
	return new Map(files.map(({ path, sha }) => [path, sha]));
}

/** The path and Git ID of each file that the CMS lists. */
export async function readSiteFiles(options: GitHubApiOptions, commit: string) {
	const files = await readTree(options, commit);
	return new Map([...files].filter(([path]) => isSiteFile(path)));
}

/** The content of a file, by its Git ID. */
export async function readBlob(options: GitHubApiOptions, sha: string) {
	const response = await githubResponse(options, "/git/blobs/" + sha, {
		headers: { accept: "application/vnd.github.raw+json" },
	});
	if (!response.ok || !response.body) throw new Error("GitHub did not send the file (status " + response.status + ").");
	return response.body;
}

async function commitFiles(options: GitHubApiOptions, { parent, message, author, files, upload }: CommitInput) {
	const written = new Map<string, string | null>();
	// One at a time: a few uploads together would fill a Worker's memory.
	for (const { path, content } of files) {
		if (!content) written.set(path, null);
		else if ("sha" in content) written.set(path, content.sha);
		else if ("text" in content) written.set(path, await createBlob(options, content.text, "utf-8"));
		else written.set(path, await createBlob(options, Buffer.from(upload(content.upload)).toString("base64"), "base64"));
	}

	const committer = options.committer ?? DEFAULT_COMMITTER;
	const base = await githubJson<{ tree: { sha: string } }>(options, "/git/commits/" + parent);
	const tree = await post<{ sha: string }>(options, "/git/trees", {
		base_tree: base.tree.sha,
		tree: [...written].map(([path, sha]) => ({ path, mode: "100644", type: "blob", sha })),
	});
	const commit = await post<{ sha: string }>(options, "/git/commits", {
		message,
		tree: tree.sha,
		parents: [parent],
		author: author ?? committer,
		committer,
	});
	await moveBranch(options, commit.sha);
	return { commit: commit.sha, files: written };
}

async function moveBranch(options: GitHubApiOptions, sha: string) {
	const response = await githubResponse(options, "/git/refs/heads/" + options.branch, {
		method: "PATCH",
		body: JSON.stringify({ sha, force: false }),
	});
	if (response.ok) return;
	const reason = await response.text();
	if (response.status === 422 && reason.includes("fast forward")) throw new SiteChangedError();
	throw new Error(`GitHub did not move the branch (status ${response.status}): ${reason}`);
}

async function createBlob(options: GitHubApiOptions, content: string, encoding: "utf-8" | "base64") {
	const blob = await post<{ sha: string }>(options, "/git/blobs", { content, encoding });
	return blob.sha;
}
