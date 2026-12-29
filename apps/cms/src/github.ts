import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { MANIFEST_PATH } from "./export-plan.js";
import { exportStoreToHugo } from "./exporter.js";
import type { CmsStore } from "./store.js";

export interface GitHubPublishOptions {
	repo: string;
	branch: string;
	baseBranch?: string;
	authorName?: string;
	authorEmail?: string;
}

export interface GitHubPublishResult {
	repo: string;
	branch: string;
	commit: string | null;
	files: string[];
	changed: boolean;
}

function git(args: string[], cwd: string): string {
	const result = spawnSync("git", args, { cwd, encoding: "utf8" });
	if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed\n${result.stdout}\n${result.stderr}`);
	return result.stdout.trim();
}

function remoteBranchExists(cwd: string, branch: string): boolean {
	const result = spawnSync("git", ["ls-remote", "--exit-code", "--heads", "origin", branch], { cwd, encoding: "utf8" });
	if (result.status === 0) return true;
	if (result.status === 2) return false;
	throw new Error(`git ls-remote failed\n${result.stdout}\n${result.stderr}`);
}

export function publishStoreToGitHub(store: CmsStore, options: GitHubPublishOptions): GitHubPublishResult {
	if (!/^[\w.-]+\/[\w.-]+$/.test(options.repo)) throw new Error(`Invalid GitHub repository ${options.repo}`);
	if (!/^\w[\w./-]*$/.test(options.branch)) throw new Error(`Invalid GitHub branch ${options.branch}`);

	const workDir = mkdtempSync(join(tmpdir(), "cms-for-hugo-github-"));
	const cloneDir = join(workDir, "repo");
	try {
		git(["clone", "--quiet", `https://github.com/${options.repo}.git`, cloneDir], workDir);
		const defaultBase = git(["rev-parse", "--abbrev-ref", "origin/HEAD"], cloneDir);
		const checkoutBase = remoteBranchExists(cloneDir, options.branch)
			? `origin/${options.branch}`
			: options.baseBranch
				? `origin/${options.baseBranch}`
				: defaultBase;
		git(["checkout", "--quiet", "-B", options.branch, checkoutBase], cloneDir);

		const files = exportStoreToHugo(store, cloneDir);
		git(["add", "-f", "--", MANIFEST_PATH], cloneDir);
		const changed = git(["status", "--porcelain"], cloneDir) !== "";
		let commit: string | null = null;
		if (changed) {
			git(["add", "-A"], cloneDir);
			git(
				[
					"-c",
					`user.name=${options.authorName ?? "CMS for Hugo"}`,
					"-c",
					`user.email=${options.authorEmail ?? "cms-for-hugo@localhost"}`,
					"commit",
					"--quiet",
					"-m",
					"publish Hugo content",
				],
				cloneDir,
			);
			commit = git(["rev-parse", "HEAD"], cloneDir);
		}
		git(["push", "--quiet", "-u", "origin", options.branch], cloneDir);

		return { repo: options.repo, branch: options.branch, commit, files: files.map((file) => file.path), changed };
	} finally {
		if (existsSync(workDir)) rmSync(workDir, { recursive: true, force: true });
	}
}
