import assert from "node:assert/strict";
import { mkdirSync, cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createCmsApp } from "../apps/cms/src/app.js";

interface ApiResult {
	status: number;
	body: any;
}

function assertApi(result: ApiResult, status: number, action: string): void {
	assert.equal(result.status, status, `${action}: ${JSON.stringify(result.body)}`);
}

async function callApi(app: ReturnType<typeof createCmsApp>, path: string, init?: RequestInit): Promise<ApiResult> {
	const response = await app.fetch(new Request(`http://verify.test/_emdash/api${path}`, init));
	return { status: response.status, body: await response.json().catch(() => null) };
}

function jsonInit(value: unknown, method = "POST"): RequestInit {
	return { method, headers: { "content-type": "application/json" }, body: JSON.stringify(value) };
}

function runHugo(siteDir: string): void {
	const result = spawnSync("hugo", ["--source", siteDir, "--destination", join(siteDir, "public"), "--cleanDestinationDir"], {
		encoding: "utf8",
	});
	assert.equal(result.status, 0, `hugo build failed\n${result.stdout}\n${result.stderr}`);
}

async function verifyNativePaths(workDir: string): Promise<void> {
	const site = join(workDir, "native");
	const pages = [
		"content/_index.md",
		"content/blog/_index.md",
		"content/blog/nested/one/index.md",
		"content/blog/other/one/index.md",
		"content/blog/flat.md",
	];
	const originals = pages.map((path) => `---\r\ntitle: "${path}" # keep\r\n---\r\n{{< example >}}\r\n`);
	for (const [index, path] of pages.entries()) {
		mkdirSync(dirname(join(site, path)), { recursive: true });
		writeFileSync(join(site, path), originals[index]);
	}

	const app = createCmsApp({ databasePath: join(workDir, "native.db"), hugoSiteDir: site });
	for (const [step, action] of ["import", "export", "import"].entries()) {
		const result = await callApi(app, "/hugo/" + action, { method: "POST" });
		assertApi(result, 200, action);
		if (action === "import") assert.equal(result.body.data.count, pages.length);

		const listing = await callApi(app, "/content/blog");
		assertApi(listing, 200, "list imported pages");
		assert.equal(listing.body.data.total, 4);
		const page = listing.body.data.items.find((item: { slug: string }) => item.slug === "flat");
		if (step > 0) assert.equal(page.data.title, "Draft title");
		else {
			const draft = await callApi(app, "/content/blog/" + page.id, jsonInit({ data: { title: "Draft title" } }, "PUT"));
			assertApi(draft, 200, "save a draft without modifying the source");
		}

		const manifest = JSON.parse(readFileSync(join(site, ".cms-for-hugo/export-manifest.json"), "utf8"));
		assert.deepEqual(Object.keys(manifest.files).sort(), [...pages].sort());
		for (const [index, path] of pages.entries()) {
			assert.equal(readFileSync(join(site, path), "utf8"), originals[index]);
		}
	}
}

async function main(): Promise<void> {
	const root = fileURLToPath(new URL("..", import.meta.url));
	const workDir = mkdtempSync(join(tmpdir(), "cms-for-hugo-slice-"));
	await verifyNativePaths(workDir);
	const siteDir = join(workDir, "site");
	cpSync(join(root, "fixtures/basic-site"), siteDir, { recursive: true });

	const app = createCmsApp({ databasePath: join(workDir, "cms.db"), hugoSiteDir: siteDir });
	const importResult = await callApi(app, "/hugo/import", { method: "POST" });
	assertApi(importResult, 200, "import the handwritten fixture");
	assert.equal(importResult.body.data.count, 1);

	const importedPath = join(siteDir, "content/posts/imported/index.md");
	const canonicalImported = readFileSync(importedPath);
	const originalImported = readFileSync(join(root, "fixtures/basic-site/content/posts/imported/index.md"));
	assert.deepEqual(canonicalImported, originalImported, "import/export must round-trip the handwritten Markdown byte for byte");

	const form = new FormData();
	form.set("file", new File([new Uint8Array([37, 80, 68, 70, 10])], "note.pdf", { type: "application/pdf" }));
	const mediaResult = await callApi(app, "/media", { method: "POST", body: form });
	assertApi(mediaResult, 201, "upload a PDF through the media API");
	const mediaId = mediaResult.body.data.item.id;

	const body = [
		{
			_type: "block",
			style: "normal",
			markDefs: [],
			children: [
				{ _type: "span", text: "Published body with " },
				{ _type: "span", text: "strong text", marks: ["strong"] },
			],
		},
		{ _type: "shortcode", name: "pdf", attributes: { file: "note.pdf", title: "Published PDF", open: true } },
	];
	const createResult = await callApi(
		app,
		"/content/posts",
		jsonInit({
			slug: "published-post",
			data: { title: "Published post", date: "2026-01-02T00:00:00Z", description: "API created", body, pdf: mediaId },
		}),
	);
	assertApi(createResult, 201, "create the published post as a draft");
	const publishedId = createResult.body.data.item.id;

	const draftResult = await callApi(
		app,
		"/content/posts",
		jsonInit({ slug: "draft-post", data: { title: "Unpublished draft", date: "2026-01-03T00:00:00Z", body } }),
	);
	assertApi(draftResult, 201, "create a draft post");
	assert.equal(existsSync(join(siteDir, "content/posts/draft-post.md")), false, "drafts must not materialize");

	const publishResult = await callApi(app, `/content/posts/${publishedId}/publish`, { method: "POST", body: "{}" });
	assertApi(publishResult, 200, "publish through the content API");
	assert.equal(existsSync(join(siteDir, "content/posts/published-post/index.md")), true, "a resource-bearing post must be a leaf bundle");
	assert.equal(existsSync(join(siteDir, "content/posts/published-post/note.pdf")), true, "the page resource must materialize");
	assert.equal(existsSync(join(siteDir, "content/posts/draft-post.md")), false, "the second draft must stay absent");

	runHugo(siteDir);
	const publishedHtml = readFileSync(join(siteDir, "public/posts/published-post/index.html"), "utf8");
	assert.match(publishedHtml, /Published body with <strong>strong text<\/strong>/);
	assert.match(publishedHtml, /Published PDF/);
	assert.equal(existsSync(join(siteDir, "public/posts/draft-post/index.html")), false, "Hugo must not render the draft post");
	assert.equal(existsSync(join(siteDir, "public/posts/imported/index.html")), true, "Hugo must render the imported fixture");

	writeFileSync(importedPath, `${canonicalImported.toString("utf8")}\n<!-- outside edit -->\n`);
	const conflictResult = await callApi(app, "/hugo/export", { method: "POST" });
	assertApi(conflictResult, 409, "an outside edit must block silent overwriting");
	assert.equal(conflictResult.body.error.code, "EXTERNAL_EDIT_CONFLICT");
	writeFileSync(importedPath, canonicalImported);

	const cleanExport = await callApi(app, "/hugo/export", { method: "POST" });
	assertApi(cleanExport, 200, "export after restoring the managed file");
	const secondImport = await callApi(app, "/hugo/import", { method: "POST" });
	assertApi(secondImport, 200, "import the managed site again");
	assert.deepEqual(readFileSync(importedPath), canonicalImported, "a repeated import/export round-trip must stay byte stable");

	const unpublishResult = await callApi(app, `/content/posts/${publishedId}/unpublish`, { method: "POST", body: "{}" });
	assertApi(unpublishResult, 200, "unpublish through the content API");
	assert.equal(existsSync(join(siteDir, "content/posts/published-post/index.md")), false, "unpublished content must be removed");
	runHugo(siteDir);
	assert.equal(existsSync(join(siteDir, "public/posts/published-post/index.html")), false, "unpublished HTML must be absent");

	rmSync(workDir, { recursive: true, force: true });
	console.log("verified: API import, publication, Hugo build, resource output, draft exclusion, outside-edit conflict and round-trip stability");
}

await main();
