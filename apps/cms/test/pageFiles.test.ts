import { afterEach, expect, mock, spyOn, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createCmsApi } from "../src/api";
import { createNodeRuntime } from "../src/app";
import { publishFilesToGitHub } from "../src/github-api";
import { createNodeCmsStore } from "../src/node-store";
import type { Page } from "../src/store";

const sites: string[] = [];

afterEach(() => {
	mock.restore();
	for (const site of sites.splice(0)) rmSync(site, { recursive: true, force: true });
});

function fixture(siteFiles: Record<string, string>) {
	const site = mkdtempSync(join(tmpdir(), "page-files-"));
	sites.push(site);

	function write(path: string, content: string) {
		mkdirSync(dirname(join(site, path)), { recursive: true });
		writeFileSync(join(site, path), content);
	}
	for (const [path, content] of Object.entries(siteFiles)) write(path, content);

	const store = createNodeCmsStore(":memory:");
	const runtime = createNodeRuntime(site);
	const api = createCmsApi(store, runtime);

	const read = (path: string) => readFileSync(join(site, path), "utf8");
	const document = async (page: Page) => (await (await api.request("/admin/api/pages/" + page.id)).json()).data;

	function upload(name: string, content: string | Uint8Array<ArrayBuffer>) {
		const form = new FormData();
		form.set("file", new File([content], name));
		return api.request("/admin/api/resources", { method: "POST", body: form });
	}

	function send(page: Page, suffix: string, method: string, body: object) {
		return api.request("/admin/api/pages/" + page.id + suffix, {
			method,
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		});
	}

	async function attach(page: Page, ...ids: string[]) {
		const { draft } = store.page(page.id)!;
		const response = await send(page, "", "PUT", { draft, source: "Text\n", attachments: ids });
		return { status: response.status, message: (await response.json()).error?.message };
	}

	function publish(page: Page) {
		const { draft, live } = store.page(page.id)!;
		return send(page, "/publish", "POST", { draft, live });
	}

	return { store, runtime, api, write, read, document, upload, attach, publish };
}

test("a page lists the site's files in its folder, but not those of a page below it", async () => {
	const { store, runtime, document } = fixture({
		"content/unit/map.pdf": "map",
		"content/unit/img/one.png": "one",
		"content/unit/exam/exam.pdf": "exam",
		"content/unit/exam/.hidden": "hidden",
		"content/unit/exam/_content.gotmpl": "creates pages",
	});
	const unit = store.create("content/unit/_index.md", "Unit\n", true);
	const single = store.create("content/unit/notes.md", "Notes\n", true);
	const exam = store.create("content/unit/exam/index.md", "Exam\n", true);
	await runtime.exportPublished(store);

	expect((await document(unit)).siteFiles).toEqual(["img/one.png", "map.pdf"]);
	expect((await document(single)).siteFiles).toEqual(["img/one.png", "map.pdf"]);
	expect((await document(exam)).siteFiles).toEqual(["exam.pdf"]);
});

test("pages in one folder can share an upload but not a filename", async () => {
	const { store, upload, attach, publish, read } = fixture({});
	const first = store.create("content/first.md", "First\n");
	const second = store.create("content/second.md", "Second\n");
	const [guide, otherGuide] = await Promise.all(
		["guide", "other"].map(async (text) => (await (await upload("guide.pdf", text)).json()).data.id),
	);

	expect((await attach(first, guide)).status).toBe(200);
	const clash = await attach(second, otherGuide);
	expect(clash.status).toBe(400);
	expect(clash.message).toContain("content/first.md already has another file named guide.pdf");

	expect((await attach(second, guide)).status).toBe(200);
	expect((await publish(first)).status).toBe(200);
	expect((await publish(second)).status).toBe(200);
	expect(read("content/guide.pdf")).toBe("guide");
});

test("uploads have a size limit, one form for accented names, and cannot create pages", async () => {
	const { upload } = fixture({});

	for (const name of ["page.md", "_content.gotmpl", "_content.es.gotmpl"]) {
		expect((await upload(name, "text")).status).toBe(400);
	}
	const accented = await upload("gui\u0301a.pdf", "guide");
	expect((await accented.json()).data.filename).toBe("gu\u00eda.pdf");
	expect((await upload("largest.pdf", new Uint8Array(7_500_000))).status).toBe(201);
	expect((await upload("larger.pdf", new Uint8Array(7_500_001))).status).toBe(413);
});

test("publishing replaces a file on the site only if it has not changed since the CMS listed it", async () => {
	const { store, runtime, write, read, upload, attach, publish, document } = fixture({
		"content/exam/exam.pdf": "old",
		"content/exam/answers.pdf": "old",
	});
	const page = store.create("content/exam/index.md", "Exam\n", true);
	await runtime.exportPublished(store);
	const [exam, answers] = await Promise.all(
		["exam.pdf", "answers.pdf"].map(async (name) => (await (await upload(name, "new")).json()).data.id),
	);

	await attach(page, exam);
	expect((await publish(page)).status).toBe(200);
	expect(read("content/exam/exam.pdf")).toBe("new");
	expect((await document(page)).siteFiles).toEqual(["answers.pdf"]);

	write("content/exam/answers.pdf", "edited outside the CMS");
	await attach(page, exam, answers);
	expect((await publish(page)).status).toBe(409);
	expect(read("content/exam/answers.pdf")).toBe("edited outside the CMS");
});

test("a GitHub publication replaces a listed file and records its new Git ID", async () => {
	const store = createNodeCmsStore(":memory:");
	const path = "content/exam/index.md";
	const pdf = "content/exam/exam.pdf";
	store.sync("owner/site:main", undefined, "synced", new Map([[path, "Exam\n"]]));
	store.setGitFiles(new Map([[pdf, "old-id"]]));

	const [page] = store.list();
	const { id } = store.upload("exam.pdf", new TextEncoder().encode("new"));
	const saved = store.save(page, "Exam\n", [id]);
	store.setLive(saved.id, saved.draft);

	const encoded = Buffer.from("new").toString("base64");
	const written: { path: string; sha: string }[] = [];
	spyOn(globalThis, "fetch").mockImplementation((async (input: string, init?: RequestInit) => {
		const route = (init?.method ?? "GET") + " " + input.replace("https://api.github.com/repos/owner/site", "");
		const body = init?.body ? JSON.parse(String(init.body)) : {};
		if (route === "GET /git/ref/heads/main") return Response.json({ object: { sha: "synced" } });
		if (route.startsWith("GET /contents/.cms-for-hugo/")) return new Response("", { status: 404 });
		if (route === "POST /git/blobs") return Response.json({ sha: body.content === encoded ? "new-id" : "other-id" });
		if (route === "GET /git/commits/synced") return Response.json({ sha: "synced", tree: { sha: "tree" } });
		if (route === "POST /git/trees") {
			written.push(...body.tree);
			return Response.json({ sha: "next-tree" });
		}
		if (route === "POST /git/commits") return Response.json({ sha: "next", tree: { sha: "next-tree" } });
		if (route === "PATCH /git/refs/heads/main") return Response.json({});
		throw new Error(route);
	}) as typeof fetch);

	await publishFilesToGitHub(store, { repo: "owner/site", branch: "main", token: "fixture" });
	expect(written).toContainEqual(expect.objectContaining({ path: pdf, sha: "new-id" }));
	expect(store.gitFiles()).toEqual([{ path: pdf, sha: "new-id" }]);
	expect(store.head("owner/site:main")).toBe("next");
});
