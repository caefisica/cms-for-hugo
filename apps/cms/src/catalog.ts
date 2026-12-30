import { gunzipSync } from "node:zlib";
import { validPagePath } from "./export-plan.js";
import { currentCommit, readChanges, readSiteFiles, targetName, type GitHubApiOptions } from "./github-api.js";
import type { ContentLanguage } from "./languages.js";
import type { CmsStore } from "./store.js";

export interface Catalog {
	commit: string;
	languages: ContentLanguage[];
	/** The site's pages as gzipped JSON in Base64. */
	data: string;
	/** Where the site shows each page, by the page's path and without the first slash. */
	addresses: Record<string, string>;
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

export async function importCatalog(store: CmsStore, catalog: Catalog, options: GitHubApiOptions) {
	const target = targetName(options);
	const before = store.head(target);
	const head = await currentCommit(options);
	if (!head) throw new Error("The GitHub branch is unavailable.");
	// The languages come from the site's configuration, which only a deployment of the CMS reads again.
	store.setLanguages(catalog.languages);
	if (head === before) {
		// A workspace from before the CMS listed files is up to date but has none.
		if (!store.gitFiles().length) store.setGitFiles(await readSiteFiles(options, head));
		return [];
	}

	const changes = before ? new Map<string, string | null>() : snapshot(catalog);
	const base = before ?? catalog.commit;
	if (base !== head) {
		const delta = await readChanges(options, base, head);
		for (const [path, source] of delta) changes.set(path, source);
		if ((await currentCommit(options)) !== head) throw new Error("GitHub changed during sync. Try again.");
	}
	const files = await readSiteFiles(options, head);
	store.sync(target, before, head, changes);
	store.setGitFiles(files);
	return [...changes.keys()].map((path) => ({ path }));
}
