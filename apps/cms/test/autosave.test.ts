import { expect, test } from "bun:test";
import { createCmsApi } from "../src/api";
import { createNodeRuntime } from "../src/app";
import { createNodeCmsStore } from "../src/node-store";

test("autosaves replace only the temporary revision and reject stale tabs", async () => {
	const store = createNodeCmsStore(":memory:");
	const page = store.create("content/story.md", "Original", true);
	const api = createCmsApi(store, createNodeRuntime("fixtures/basic-site"));

	function save(draft: string, source: string, autosave: boolean) {
		return api.request("/admin/api/pages/" + page.id, {
			method: "PUT",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ draft, source, autosave, attachments: [] }),
		});
	}

	expect((await save(page.draft, "First", true)).status).toBe(200);
	const first = store.page(page.id)!.draft;
	expect((await save(first, "Second", true)).status).toBe(200);
	expect((await save(first, "Stale", false)).status).toBe(409);
	expect(store.history(page.id)).toHaveLength(2);
	expect(store.version(page.id, page.live!)?.source).toBe("Original");

	const second = store.page(page.id)!;
	expect(store.isAutosave(second)).toBe(true);
	expect((await save(second.draft, "Second", false)).status).toBe(200);
	const kept = store.page(page.id)!;
	expect(store.isAutosave(kept)).toBe(false);
	expect((await save(kept.draft, "Third", true)).status).toBe(200);
	expect(store.history(page.id)).toHaveLength(3);
	expect(store.version(page.id, kept.draft)?.source).toBe("Second");

	// Going back to the published text leaves no draft, and only the version saved by hand stays in history.
	expect((await save(store.page(page.id)!.draft, "Original", true)).status).toBe(200);
	const restored = store.page(page.id)!;
	expect(restored.draft).toBe(page.live!);
	expect(store.history(page.id)).toHaveLength(2);
	expect((await save(restored.draft, "Original", false)).status).toBe(200);
	expect(store.page(page.id)).toEqual(restored);
});
