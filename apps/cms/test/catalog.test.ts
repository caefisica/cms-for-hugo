import { expect, test, spyOn, afterEach, mock } from "bun:test";
import { createCmsApi } from "../src/api";
import { createNodeRuntime } from "../src/app";
import { gzipSync } from "node:zlib";
import { importCatalog } from "../src/catalog";
import { publishFilesToGitHub } from "../src/github-api";
import { hashContent } from "@cms-for-hugo/hugo";
import { createNodeCmsStore } from "../src/node-store";

const options = { repo: "owner/site", branch: "main", token: "fixture" };
const path = "content/posts/story/index.md";
const catalog = {
	commit: "initial",
	data: gzipSync(JSON.stringify([{ path, source: "Original" }])).toString("base64"),
};
afterEach(() => mock.restore());

test("sync pins reads to a commit and requires three-way review before publication", async () => {
	const store = createNodeCmsStore(":memory:");
	let sha = "initial";
	spyOn(globalThis, "fetch").mockImplementation(async (input) => {
		const url = String(input);
		if (url.endsWith("/git/ref/heads/main")) return Response.json({ object: { sha } });
		if (url.endsWith("/compare/initial...second"))
			return Response.json({ status: "ahead", files: [{ filename: path, status: "modified" }] });
		if (url.endsWith("/contents/" + path + "?ref=second")) return new Response("Incoming");
		if (url.includes("/git/trees/")) return Response.json({ tree: [], truncated: false });
		throw new Error(url);
	});
	const api = createCmsApi(store, {
		...createNodeRuntime("fixtures/basic-site"),
		importHugo: () => importCatalog(store, catalog, options),
	});
	const post = (route: string, body = {}) =>
		api.request("/admin/api/" + route, {
			method: "POST",
			body: JSON.stringify(body),
			headers: { "Content-Type": "application/json" },
		});
	expect((await post("import")).status).toBe(200);
	const local = store.save(store.list()[0], "Local", []);
	sha = "second";
	expect((await post("import")).status).toBe(200);
	const route = "pages/" + local.id;
	const review = await api.request("/admin/api/" + route + "/conflict");
	expect((await review.json()).data).toMatchObject({ base: "Original", remote: "Incoming", draft: local.draft });
	const current = store.page(local.id)!;
	expect((await post(route + "/publish", current)).status).toBe(409);
	expect((await post(route + "/resolve", { ...local, choice: "remote" })).status).toBe(409);
	expect((await post(route + "/resolve", { ...current, choice: "draft" })).status).toBe(200);
	expect(store.version(local.id, local.draft)?.source).toBe("Local");
	expect(store.conflict(local.id)).toBeUndefined();
	expect(await importCatalog(store, catalog, options)).toEqual([]);
});

test("clean updates advance the draft while removed files stay recoverable", () => {
	const store = createNodeCmsStore(":memory:");
	store.sync("site", undefined, "first", new Map([[path, "First"]]));
	const initial = store.list()[0];
	store.sync("site", "first", "second", new Map([[path, "Second"]]));
	const current = store.page(initial.id)!;
	expect(current.live).toBe(current.draft);
	expect(current.draft).not.toBe(initial.draft);
	expect(store.version(initial.id, initial.draft)?.source).toBe("First");
	expect(() => store.sync("site", "first", "stale", new Map([[path, null]]))).toThrow("Sync changed");
	store.sync(
		"site",
		"second",
		"third",
		new Map([
			[path, null],
			["content/new.md", "Second"],
		]),
	);
	expect(store.page(initial.id)?.live).toBeNull();
	expect(
		store
			.list()
			.filter((page) => page.live)
			.map((page) => page.path),
	).toEqual(["content/new.md"]);
	expect(store.conflict(initial.id)?.base).toBe(current.live);
});

test("a moving branch leaves the database untouched", async () => {
	const store = createNodeCmsStore(":memory:");
	spyOn(globalThis, "fetch")
		.mockResolvedValueOnce(Response.json({ object: { sha: "second" } }))
		.mockResolvedValueOnce(Response.json({ status: "ahead", files: [] }))
		.mockResolvedValueOnce(Response.json({ object: { sha: "third" } }));
	await expect(importCatalog(store, catalog, options)).rejects.toThrow("changed during sync");
	expect(store.list()).toEqual([]);
	expect(store.head("owner/site:main")).toBeUndefined();
});

test("a synced remote edit supersedes the old manifest only at its exact Git revision", async () => {
	const store = createNodeCmsStore(":memory:");
	store.sync("owner/site:main", undefined, "reviewed", new Map([[path, "Incoming"]]));
	const manifest = { version: 1, mappingVersion: 1, files: { [path]: hashContent("Original") } };
	const fetch = spyOn(globalThis, "fetch")
		.mockResolvedValueOnce(Response.json({ object: { sha: "reviewed" } }))
		.mockResolvedValueOnce(Response.json(manifest))
		.mockResolvedValueOnce(Response.json({ object: { sha: "newer" } }));
	expect((await publishFilesToGitHub(store, options)).changed).toBe(false);
	await expect(publishFilesToGitHub(store, options)).rejects.toThrow("Sync Git changes");
	expect(fetch).toHaveBeenCalledTimes(3);
});
