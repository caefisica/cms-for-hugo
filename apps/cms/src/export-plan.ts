import { createHash } from "node:crypto";
import { hashContent, reconcileExport, type ExportManifest, type OutputFile } from "@cms-for-hugo/hugo";
import { PAGE_EXTENSION } from "./languages.js";
import type { CmsStore } from "./store.js";

/** The ID that Git gives to a file with this content. */
export function gitBlobSha(content: Uint8Array) {
	return createHash("sha1").update(`blob ${content.length}\0`).update(content).digest("hex");
}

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

export function assertManifestUnchanged(
	previousManifest: ExportManifest | null,
	actual: Map<string, Uint8Array>,
): void {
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

export function validPagePath(path: string): boolean {
	return path.startsWith("content/") && PAGE_EXTENSION.test(path) && path.split("/").every((part) => validName(part));
}

/** A file under content/ that is neither a page nor a template that creates pages (_content.gotmpl). */
export function validFilePath(path: string): boolean {
	return (
		path.startsWith("content/") &&
		!/(\.md|\.markdown|\/_content(\.[^/]*)?\.gotmpl)$/i.test(path) &&
		path.split("/").every((part) => validName(part))
	);
}

/** A file that the CMS lists: one of a page's, or one that every page can use, which the CMS never changes. */
export function isSiteFile(path: string): boolean {
	const shared = /^(static|assets)\//.test(path) && path.split("/").every((part) => validName(part));
	return shared || validFilePath(path);
}

export function validName(name: string): boolean {
	return Boolean(name) && !name.startsWith(".") && !/[\\/:\x00-\x1f]/.test(name);
}

export function assertKnownRemovals(store: CmsStore, paths: string[]) {
	if (!paths.length) return;
	const known = new Set(store.list().map((page) => page.path));
	const versions = store.db
		.prepare(
			`SELECT DISTINCT pages.path, versions.attachments FROM pages
		JOIN versions ON versions.page = pages.id WHERE attachments != '[]'`,
		)
		.all() as { path: string; attachments: string }[];
	for (const { path, attachments } of versions) {
		const directory = path.slice(0, path.lastIndexOf("/") + 1);
		for (const id of JSON.parse(attachments)) {
			const filename = store.filename(id);
			if (filename) known.add(directory + filename);
		}
	}

	const unknown = paths.filter((path) => !known.has(path));
	if (unknown.length) throw new ExternalEditConflict(unknown, []);
}

export function materializeStore(store: CmsStore): OutputFile[] {
	const files = new Map<string, OutputFile>();
	function add(path: string, content: OutputFile["content"]) {
		if (files.has(path)) throw new Error("Duplicate output " + path);
		files.set(path, { path, content });
	}

	const attached = new Set<string>();
	for (const page of store.list()) {
		if (!page.live) continue;
		if (!validPagePath(page.path)) throw new Error("Invalid page path " + page.path);
		const revision = store.version(page.id, page.live)!;
		add(page.path, revision.source);

		const directory = page.path.slice(0, page.path.lastIndexOf("/") + 1);
		for (const id of revision.attachments) {
			// Two pages in one folder can share an upload.
			if (attached.has(directory + id)) continue;
			attached.add(directory + id);
			const resource = store.resource(id);
			if (!resource || !validName(resource.filename)) throw new Error("Invalid page resource");
			add(directory + resource.filename, new Uint8Array(resource.data));
		}
	}

	const manifest: ExportManifest = {
		version: 1,
		mappingVersion: 1,
		files: Object.fromEntries([...files.values()].map((file) => [file.path, hashContent(file.content)])),
	};
	add(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + "\n");
	return [...files.values()];
}

export { hashContent };
