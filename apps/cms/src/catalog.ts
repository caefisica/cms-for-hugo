import { gunzipSync } from "node:zlib";
import { ingest } from "./engine.js";
import type { CmsStore } from "./store.js";

export function importCatalog(store: CmsStore, catalog: { commit: string; data: string }, current?: string) {
	if (catalog.commit !== current) throw new Error("The GitHub branch changed. Rebuild the CMS before importing.");
	const bytes = gunzipSync(Buffer.from(catalog.data, "base64"), { maxOutputLength: 24 * 1024 * 1024 });
	return ingest(store, JSON.parse(bytes.toString("utf8")));
}
