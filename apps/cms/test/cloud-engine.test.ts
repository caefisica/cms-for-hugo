import { expect, test } from "bun:test";
import { cloudEngine } from "../src/cloud-engine";
import { createNodeCmsStore } from "../src/node-store";

test("the Worker uploads one archive per cold snapshot and keeps local edits on import", async () => {
	const store = createNodeCmsStore(":memory:");
	const path = "content/posts/story/index.md";
	const commit = "a".repeat(40);
	let uploads = 0;
	const service = {
		async fetch(url: string, init: RequestInit) {
			const request = new Request(url, init);
			expect(request.headers.get("X-Commit")).toBe(commit);
			expect(request.headers.has("authorization")).toBe(false);
			if (request.method === "PUT") {
				expect(await request.text()).toBe("archive");
				uploads++;
				return new Response(null, { status: 204 });
			}
			if (!uploads) return new Response(null, { status: 412 });
			if (url.endsWith("/discover")) return Response.json([{ path, source: "Original" }]);
			expect(await request.json()).toEqual({ path, source: "Draft", files: { "sample.txt": "YWJj" } });
			return Response.json("<main>Draft</main>");
		},
	};
	const engine = cloudEngine(service, async () => ({
		commit,
		archive: async () => new Response("archive").body!,
	}));

	await engine.importHugo(store);
	const page = store.list()[0];
	const saved = store.save(page, "Changed locally", []);
	await engine.importHugo(store);
	expect(store.list()).toEqual([saved]);
	const html = await engine.preview(path, "Draft", [{ filename: "sample.txt", data: new TextEncoder().encode("abc") }]);
	expect(html).toBe("<main>Draft</main>");
	expect(uploads).toBe(1);
});
