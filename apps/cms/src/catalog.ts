import { gunzipSync } from "node:zlib";
import { validPagePath } from "./export-plan.js";
import { currentCommit, readChanges, type GitHubApiPublishOptions } from "./github-api.js";
import type { CmsStore } from "./store.js";

interface Catalog {
	commit: string;
	data: string;
}

function snapshot(catalog: Catalog) {
	const bytes = gunzipSync(Buffer.from(catalog.data, "base64"), { maxOutputLength: 24 * 1024 * 1024 });
	const changes = new Map<string, string | null>();
	for (const { path, source } of JSON.parse(bytes.toString("utf8"))) {
		if (!validPagePath(path) || typeof source !== "string") throw new Error("Invalid Hugo page " + path);
		changes.set(path, source);
	}
	return changes;
}

export async function importCatalog(store: CmsStore, catalog: Catalog, options: GitHubApiPublishOptions) {
	const target = options.repo + ":" + options.branch;
	const before = store.head(target);
	const head = await currentCommit(options);
	if (!head) throw new Error("The GitHub branch is unavailable.");
	if (head === before) return [];

	const changes = before ? new Map<string, string | null>() : snapshot(catalog);
	const base = before ?? catalog.commit;
	if (base !== head) {
		const delta = await readChanges(options, base, head);
		for (const [path, source] of delta) changes.set(path, source);
		if ((await currentCommit(options)) !== head) throw new Error("GitHub changed during sync. Try again.");
	}
	store.sync(target, before, head, changes);
	return [...changes.keys()].map((path) => ({ path }));
}
