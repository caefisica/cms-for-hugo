import assert from "node:assert/strict";
import { githubSite, SiteChangedError } from "../apps/cms/src/github-api.js";
import { createNodeCmsStore } from "../apps/cms/src/node-store.js";
import { Publications } from "../apps/cms/src/publications.js";

const token = process.env.GITHUB_TOKEN;
if (!token) throw new Error("GITHUB_TOKEN is required");

const repo = "caefisica/cms-for-hugo";
const branch = "verify/hugo-api-target";
const folder = `content/posts/verify-${Date.now()}/`;
const source = "---\ntitle: Verificación\n---\nPublished through the GitHub REST target.\n";
const pdf = new Uint8Array([37, 80, 68, 70, 10, 255, 0]);

const site = githubSite({ repo, branch, token });
const store = createNodeCmsStore(":memory:");
const publications = new Publications(store, { github: () => site });

const start = await site.head();
assert.ok(start, "the verification branch must exist");
const before = await site.files(start);
store.sync(site.target, undefined, start, new Map());

const page = store.create(folder + "index.md", source);
const saved = store.save(page, source, [store.upload("proof.pdf", pdf).id]);
await publications.publish([{ page: saved.id, live: saved.draft }]);

const published = await site.head();
assert.ok(published && published !== start, "a publication must add a commit");
assert.equal(new TextDecoder().decode(await read(published, "index.md")), source);
assert.deepEqual(await read(published, "proof.pdf"), pdf);
assert.equal((await site.files(published)).size, before.size + 2, "a publication must change only its own files");
assert.equal(await site.includes(published, start), true);
assert.equal(await site.includes(start, published), false);

const late = { path: folder + "late.md", content: { text: "Late\n" } };
await assert.rejects(
	site.commit({ parent: start, message: "Late", files: [late], upload: () => pdf }),
	SiteChangedError,
	"a commit on an old parent must not move the branch",
);
assert.equal(await site.head(), published);

await publications.undo(publications.list()[0].id);
const undone = await site.head();
assert.deepEqual(await site.files(undone!), before, "undo must restore every file");

console.log(`verified on ${repo}@${branch}: publish a page and a PDF, refuse a late commit, undo`);

async function read(commit: string, name: string) {
	const response = await fetch(`https://api.github.com/repos/${repo}/contents/${folder}${name}?ref=${commit}`, {
		headers: {
			accept: "application/vnd.github.raw+json",
			authorization: "Bearer " + token,
			"user-agent": "cms-for-hugo",
		},
	});
	assert.equal(response.status, 200, name + " must be on the publishing branch");
	return new Uint8Array(await response.arrayBuffer());
}
