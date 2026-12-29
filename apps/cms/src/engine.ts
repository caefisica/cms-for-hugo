import type { CmsRuntime } from "./api.js";
import { validPagePath } from "./export-plan.js";
import type { CmsStore } from "./store.js";

export interface ImportedHugoEntry {
	path: string;
}

type Entry = ImportedHugoEntry & { source: string };
type Execute = (operation: "discover" | "preview", body: string) => Promise<unknown>;

export function ingest(store: CmsStore, entries: Entry[]) {
	const known = new Set(store.list().map((page) => page.path));
	const pages = new Map<string, string>();
	for (const { path, source } of entries) {
		if (!validPagePath(path) || typeof source !== "string") throw new Error("Invalid Hugo page " + path);
		pages.set(path, source);
	}

	store.importPages([...pages].filter(([path]) => !known.has(path)));
	return [...pages.keys()].map((path) => ({ path }));
}

export function hugoEngine(execute: Execute) {
	const preview: NonNullable<CmsRuntime["preview"]> = async (path, source, resources) => {
		const files = Object.fromEntries(
			resources.map(({ filename, data }) => [filename, Buffer.from(new Uint8Array(data)).toString("base64")]),
		);
		const html = await execute("preview", JSON.stringify({ path, source, files }));
		if (typeof html !== "string") throw new Error("Invalid Hugo preview");
		return html;
	};

	return {
		preview,
		async importHugo(store: CmsStore) {
			const entries = await execute("discover", "{}");
			if (!Array.isArray(entries)) throw new Error("Invalid Hugo inventory");
			return ingest(store, entries);
		},
	};
}
