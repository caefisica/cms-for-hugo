import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createCmsApp } from "../apps/cms/src/app.js";

const repo = process.env.CMS_FOR_HUGO_VERIFY_REPO ?? "caefisica/cms-for-hugo";
const branch = process.env.CMS_FOR_HUGO_VERIFY_BRANCH ?? "verify/hugo-target";

async function call(app: ReturnType<typeof createCmsApp>, path: string, init?: RequestInit): Promise<any> {
	const response = await app.fetch(new Request(`http://verify.test/admin/api${path}`, init));
	const body = await response.json().catch(() => null);
	assert.equal(response.ok, true, `${path}: ${JSON.stringify(body)}`);
	return body.data;
}

async function main(): Promise<void> {
	const root = fileURLToPath(new URL("..", import.meta.url));
	const workDir = mkdtempSync(join(tmpdir(), "cms-for-hugo-github-proof-"));
	const siteDir = join(workDir, "site");
	cpSync(join(root, "fixtures/basic-site"), siteDir, { recursive: true });

	const app = createCmsApp({ databasePath: join(workDir, "cms.db"), hugoSiteDir: siteDir });
	await call(app, "/import", { method: "POST" });
	const created = await call(app, "/pages", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({
			path: "content/posts/github-target-proof.md",
			source: "---\ntitle: GitHub target proof\ndate: 2026-01-04T00:00:00Z\ndraft: false\n---\n\nThis file was published to a GitHub branch.\n",
		}),
	});
	await call(app, `/pages/${created.id}/publish`, { method: "POST", body: JSON.stringify({ draft: created.draft, live: null }) });
	const published = await call(app, "/github", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ repo, branch }),
	});
	assert.equal(published.repo, repo);
	assert.equal(published.branch, branch);
	assert.equal(published.files.includes("content/posts/github-target-proof.md"), true);

	const repeated = await call(app, "/github", {
		method: "POST",
		headers: { "content-type": "application/json" },
		body: JSON.stringify({ repo, branch }),
	});
	assert.equal(repeated.changed, false);

	const remote = spawnSync(
		"gh",
		["api", `repos/${repo}/contents/content/posts/github-target-proof.md?ref=${branch}`, "--jq", ".content"],
		{ encoding: "utf8" },
	);
	assert.equal(remote.status, 0, `remote proof read failed\n${remote.stdout}\n${remote.stderr}`);
	const remoteMarkdown = Buffer.from(remote.stdout.trim(), "base64").toString("utf8");
	assert.match(remoteMarkdown, /title: GitHub target proof/);
	assert.match(remoteMarkdown, /published to a GitHub branch/);

	rmSync(workDir, { recursive: true, force: true });
	console.log(`verified: https://github.com/${repo}/tree/${branch}/content/posts/github-target-proof.md`);
}

await main();
