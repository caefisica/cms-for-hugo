import { expect, test } from "bun:test";
import { gzipSync } from "node:zlib";
import { importCatalog } from "../src/catalog";
import { createNodeCmsStore } from "../src/node-store";

test("the Worker accepts only the current Hugo inventory and keeps local drafts", () => {
	const store = createNodeCmsStore(":memory:");
	const pages = [{ path: "content/posts/story/index.md", source: "Original" }];
	const catalog = { commit: "current", data: gzipSync(JSON.stringify(pages)).toString("base64") };

	expect(() => importCatalog(store, catalog, "different")).toThrow("branch changed");
	expect(store.list()).toHaveLength(0);
	importCatalog(store, catalog, "current");
	const saved = store.save(store.list()[0], "Changed locally", []);
	importCatalog(store, catalog, "current");
	expect(store.list()).toEqual([saved]);
});
