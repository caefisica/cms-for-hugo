import assert from "node:assert/strict";
import { publishFilesToGitHub } from "../apps/cms/src/github-api.js";
import { createNodeCmsStore } from "../apps/cms/src/node-store.js";

const token = process.env.GITHUB_TOKEN;
if (!token) throw new Error("GITHUB_TOKEN is required");

const repo = "caefisica/cms-for-hugo";
const branch = "verify/hugo-api-target";
const store = createNodeCmsStore(":memory:");
const media = store.upload("api-proof.pdf", new Uint8Array([37, 80, 68, 70, 10]));
const source = "---\ntitle: GitHub API proof\n---\nPublished through the GitHub REST target.\n";
const page = store.create("content/posts/github-api-proof/index.md", source);
const saved = store.save(page, source, [media.id]);
store.setLive(page.id, saved.draft);

const first = await publishFilesToGitHub(store, { repo, branch, token });
assert.equal(first.repo, repo);
assert.equal(first.branch, branch);
assert.ok(first.files.includes("content/posts/github-api-proof/index.md"));
assert.ok(first.files.includes("content/posts/github-api-proof/api-proof.pdf"));

const second = await publishFilesToGitHub(store, { repo, branch, token });
assert.equal(second.changed, false, "a repeated publication of the same live revisions must not create a commit");

const markdownResponse = await fetch(`https://raw.githubusercontent.com/${repo}/${branch}/content/posts/github-api-proof/index.md`, {
	headers: { authorization: `Bearer ${token}`, "user-agent": "cms-for-hugo" },
});
assert.equal(markdownResponse.status, 200, "the proof Markdown must be readable on the publishing branch");
const markdown = await markdownResponse.text();
assert.match(markdown, /title: GitHub API proof/);
assert.match(markdown, /Published through the GitHub REST target/);

const pdfResponse = await fetch(`https://raw.githubusercontent.com/${repo}/${branch}/content/posts/github-api-proof/api-proof.pdf`, {
	headers: { authorization: `Bearer ${token}`, "user-agent": "cms-for-hugo" },
});
assert.equal(pdfResponse.status, 200, "the proof page resource must be readable on the publishing branch");
assert.deepEqual(Array.from(new Uint8Array(await pdfResponse.arrayBuffer())), [37, 80, 68, 70, 10]);

console.log(`verified: GitHub REST publication on ${repo}@${branch}, binary resources and repeated-publish idempotence`);
