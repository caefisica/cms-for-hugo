import {
	hashContent,
	materializeHugo,
	reconcileExport,
	type ExportManifest,
	type MaterializedContentItem,
	type OutputFile,
} from "@cms-for-hugo/hugo";
import type { CmsStore } from "./store.js";

export class ExternalEditConflict extends Error {
	readonly modified: string[];
	readonly missing: string[];

	constructor(modified: string[], missing: string[]) {
		super(`Hugo target has outside edits: ${[...modified, ...missing].join(", ")}`);
		this.name = "ExternalEditConflict";
		this.modified = modified;
		this.missing = missing;
	}
}

export const MANIFEST_PATH = ".cms-for-hugo/export-manifest.json";

export function assertManifestUnchanged(previousManifest: ExportManifest | null, actual: Map<string, Uint8Array>): void {
	if (!previousManifest) return;
	const result = reconcileExport(previousManifest, actual);
	if (result.modified.length > 0 || result.missing.length > 0) {
		throw new ExternalEditConflict(result.modified, result.missing);
	}
}

export function staleOutputPaths(previousManifest: ExportManifest | null, nextFiles: OutputFile[]): string[] {
	if (!previousManifest) return [];
	const nextPaths = new Set(nextFiles.map((file) => file.path));
	return Object.keys(previousManifest.files).filter((path) => !nextPaths.has(path));
}

export function materializeStore(store: CmsStore): OutputFile[] {
	const collections = store.listCollections().map((collection) => {
		const fields = store.listFields(collection.slug);
		return {
			collection: collection.slug,
			bodyField: fields.find((field) => field.type === "portableText")?.slug ?? "body",
			resourceFields: fields.filter((field) => field.type === "file" || field.type === "image").map((field) => field.slug),
		};
	});
	const items: MaterializedContentItem[] = store.publishedContent().map((item) => ({
		id: item.id,
		collection: item.type,
		slug: item.slug,
		status: "published",
		data: item.data,
		source: store.hugoSource(item),
		resources: store.mediaForContent(item),
	}));
	return materializeHugo(items, { collections, manifestPath: MANIFEST_PATH });
}

export { hashContent };
