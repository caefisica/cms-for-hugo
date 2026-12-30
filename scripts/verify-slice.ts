import { createNodeSqlDatabase } from "../apps/cms/src/node-store.js";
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
	const response = await app.fetch(new Request(`http://verify.test/admin/api${path}`, init));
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

type App = ReturnType<typeof createCmsApp>;

async function api(app: App, path: string, init?: RequestInit, status = 200) {
	const result = await callApi(app, path, init);
	assertApi(result, status, path);
	return result.body.data;
}

async function verifyUpgrade(workDir: string) {
	const databasePath = join(workDir, "upgrade.db");
	const db = createNodeSqlDatabase(databasePath);
	db.exec(`
		CREATE TABLE content (id, collection, draft_revision_id, live_revision_id, deleted_at);
		CREATE TABLE revisions (id, content_id, slug, data_json, created_at);
		CREATE TABLE fields (collection_id, slug, type);
		CREATE TABLE collections (id, slug);
		CREATE TABLE media (id, filename, data);
		INSERT INTO content VALUES ('page', 'posts', 'draft', 'live', NULL);
		INSERT INTO revisions VALUES ('live', 'page', 'test', '{"title":"Original"}', '2026-01-01');
		INSERT INTO revisions VALUES ('draft', 'page', 'test', '{"title":"Edited"}', '2026-01-02');
	`);

	const options = { databasePath, hugoSiteDir: join(workDir, "upgrade") };
	const app = createCmsApp(options);
	const draft = await api(app, "/pages/page");
	assert.equal(draft.path, "content/posts/test.md");
	assert.match(draft.source, /title: Edited/);
	await api(app, "/export", jsonInit({}));
	assert.match(readFileSync(join(options.hugoSiteDir, draft.path), "utf8"), /title: Original/);

	const reopened = createCmsApp(options);
	assert.equal((await api(reopened, "/pages/page")).history.length, 2);
}

async function verifyNativePaths(workDir: string) {
	const site = join(workDir, "native");
	mkdirSync(join(site, "layouts/shortcodes"), { recursive: true });
	writeFileSync(join(site, "layouts/shortcodes/example.html"), "<p>Example</p>");
	const paths = ["_index.md", "blog/_index.md", "blog/a/one/index.md", "blog/b/one/index.md", "blog/flat.md"]
		.map((path) => "content/" + path);
	const source = '+++\r\ntitle = "Untouched" # keep\r\n+++\r\n{{< example >}}\r\n';
	for (const path of paths) {
		mkdirSync(dirname(join(site, path)), { recursive: true });
		writeFileSync(join(site, path), source);
	}

	const app = createCmsApp({ databasePath: join(workDir, "native.db"), hugoSiteDir: site });
	assert.equal((await api(app, "/import", jsonInit({}))).count, paths.length);
	const { pages } = await api(app, "/pages");
	assert.deepEqual(pages.map((page: { path: string }) => page.path).sort(), paths.sort());
	const path = "/pages/" + pages[0].id;
	const original = await api(app, path);
	const edited = source.replace("Untouched", "Edited");
	const input = { draft: original.draft, source: edited, attachments: [] };
	const saved = await api(app, path, jsonInit(input, "PUT"));
	await api(app, path, jsonInit(input, "PUT"), 409);
	await api(app, "/import", jsonInit({}));
	assert.equal((await api(app, path)).source, edited);
	assert.equal((await api(app, path + "?revision=" + original.draft)).source, source);

	const manifest = JSON.parse(readFileSync(join(site, ".cms-for-hugo/export-manifest.json"), "utf8"));
	assert.deepEqual(Object.keys(manifest.files).sort(), paths);
	for (const file of paths) assert.equal(readFileSync(join(site, file), "utf8"), source);
	await api(app, path + "/publish", jsonInit(saved));
	assert.equal(readFileSync(join(site, original.path), "utf8"), edited);
	await api(app, "/pages", jsonInit({ path: "content/../outside.md", source }), 400);
}

async function verifyPublication(workDir: string) {
	const root = fileURLToPath(new URL("..", import.meta.url));
	const siteDir = join(workDir, "site");
	cpSync(join(root, "fixtures/basic-site"), siteDir, { recursive: true });
	const app = createCmsApp({ databasePath: join(workDir, "cms.db"), hugoSiteDir: siteDir });
	assert.equal((await api(app, "/import", jsonInit({}))).count, 1);
	const empty = createCmsApp({ databasePath: ":memory:", hugoSiteDir: siteDir });
	await api(empty, "/export", jsonInit({}), 409);

	const importedPath = join(siteDir, "content/posts/imported/index.md");
	const original = readFileSync(join(root, "fixtures/basic-site/content/posts/imported/index.md"));
	assert.deepEqual(readFileSync(importedPath), original);

	const form = new FormData();
	form.set("file", new File(["%PDF-"], "note.pdf", { type: "application/pdf" }));
	const media = await api(app, "/resources", { method: "POST", body: form }, 201);
	const path = "content/posts/published-post/index.md";
	const source = '---\ntitle: Published post\n---\nPublished body with **strong text**\n\n{{< pdf file="note.pdf" title="Published PDF" open=true >}}\n';
	const page = await api(app, "/pages", jsonInit({ path, source }), 201);
	const endpoint = "/pages/" + page.id;
	const draft = await api(app, endpoint, jsonInit({ draft: page.draft, source, attachments: [media.id] }, "PUT"));
	await api(app, "/pages", jsonInit({ path: "content/posts/draft-post.md", source }), 201);
	assert.equal(existsSync(join(siteDir, path)), false);
	let published = await api(app, endpoint + "/publish", jsonInit(draft));
	assert.equal(readFileSync(join(siteDir, path), "utf8"), source);
	assert.equal(readFileSync(join(siteDir, "content/posts/published-post/note.pdf"), "utf8"), "%PDF-");
	assert.equal(existsSync(join(siteDir, "content/posts/draft-post.md")), false);

	runHugo(siteDir);
	const html = join(siteDir, "public/posts/published-post/index.html");
	assert.match(readFileSync(html, "utf8"), /Published body with <strong>strong text<\/strong>/);
	assert.match(readFileSync(html, "utf8"), /Published PDF/);
	assert.equal(existsSync(join(siteDir, "public/posts/draft-post/index.html")), false);
	assert.ok(existsSync(join(siteDir, "public/posts/imported/index.html")));

	const broken = await api(app, endpoint, jsonInit({
		draft: published.draft,
		source: source + "\n{{< nonexistent >}}\n",
		attachments: [media.id],
	}, "PUT"));
	const pushed = await api(app, endpoint + "/publish", jsonInit(broken));
	const failed = spawnSync("hugo", ["--source", siteDir, "--destination", join(workDir, "candidate")], {
		encoding: "utf8",
	});
	assert.notEqual(failed.status, 0);
	assert.match(failed.stdout + failed.stderr, /nonexistent/);
	assert.match(readFileSync(html, "utf8"), /Published PDF/);

	const previous = await api(app, endpoint + "?revision=" + published.live);
	const restored = await api(app, endpoint, jsonInit({
		draft: pushed.draft,
		source: previous.source,
		attachments: previous.resources.map((resource: { id: string }) => resource.id),
	}, "PUT"));
	published = await api(app, endpoint + "/publish", jsonInit(restored));
	runHugo(siteDir);
	assert.equal(readFileSync(join(siteDir, path), "utf8"), source);
	assert.equal(readFileSync(join(siteDir, "content/posts/published-post/note.pdf"), "utf8"), "%PDF-");
	assert.deepEqual(readFileSync(importedPath), original);
	assert.match(readFileSync(html, "utf8"), /Published PDF/);

	writeFileSync(importedPath, "external edit");
	const conflict = await callApi(app, "/export", jsonInit({}));
	assertApi(conflict, 409, "outside edit");
	assert.equal(conflict.body.error.code, "EXTERNAL_EDIT_CONFLICT");
	writeFileSync(importedPath, original);
	await api(app, "/export", jsonInit({}));
	await api(app, endpoint + "/unpublish", jsonInit(published));
	assert.equal(existsSync(join(siteDir, path)), false);
	runHugo(siteDir);
	assert.equal(existsSync(html), false);
}

const workDir = mkdtempSync(join(tmpdir(), "cms-for-hugo-slice-"));
try {
	await verifyUpgrade(workDir);
	await verifyNativePaths(workDir);
	await verifyPublication(workDir);
	console.log("verified Markdown revisions, source preservation, publishing, resources, conflicts and Hugo builds");
} finally {
	rmSync(workDir, { recursive: true, force: true });
}
