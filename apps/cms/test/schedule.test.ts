import { test, expect, setSystemTime, afterEach } from "bun:test";
import { createCmsApi } from "../src/api";
import { createNodeCmsStore } from "../src/node-store";
import { createNodeRuntime } from "../src/app";

afterEach(() => setSystemTime());

function fixture(fail = false) {
	const store = createNodeCmsStore(":memory:");
	const page = store.create("content/story.md", "---\ntitle: Story\n---\n");
	const due = Date.now() + 60000;
	const alarms: number[] = [];
	const exported: string[] = [];
	const api = createCmsApi(store, {
		...createNodeRuntime("fixtures/basic-site"),
		assertPublishReady: () => {},
		setAlarm: async (time) => {
			alarms.push(time);
		},
		exportPublished: () => {
			if (fail) throw new Error("Target unavailable");
			exported.push(store.page(page.id)!.live!);
			return [];
		},
	});

	function send(suffix: string, body: unknown, method = "POST") {
		return api.request("/admin/api/pages/" + page.id + suffix, {
			method,
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		});
	}
	const schedule = () => send("/schedule", { draft: page.draft, due });
	return { page, store, due, alarms, exported, api, send, schedule };
}

test("the alarm exports only the scheduled revision once", async () => {
	const { page, due, alarms, exported, api, schedule } = fixture();
	expect((await schedule()).status).toBe(200);
	expect(alarms).toEqual([due]);
	await api.wake();
	expect(exported).toEqual([]);

	setSystemTime(due + 1);
	await api.wake();
	await api.wake();
	expect(exported).toEqual([page.draft]);
});

test("saving a replacement draft cancels publication", async () => {
	const { page, due, exported, api, send, schedule } = fixture();
	await schedule();
	expect((await send("", { draft: page.draft, source: "Replacement", attachments: [] }, "PUT")).status).toBe(200);
	expect((await schedule()).status).toBe(409);

	setSystemTime(due + 1);
	await api.wake();
	expect(exported).toEqual([]);
});

test("failed publication restores the previous live pointer and reports the failure", async () => {
	const { page, store, due, api, schedule } = fixture(true);
	await schedule();
	setSystemTime(due + 1);
	await api.wake();

	expect(store.page(page.id)?.live).toBeNull();
	const status = await api.request("/admin/api/pages/" + page.id + "/schedule");
	expect((await status.json()).data.error).toContain("failed");
});
