import {
	hashContent,
	reconcileExport,
	type ExportManifest,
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

export function validPagePath(path: string): boolean {
	return path.startsWith("content/") && path.endsWith(".md") &&
		path.split("/").every((part) => validName(part));
}

export function validName(name: string): boolean {
	return Boolean(name) && !name.startsWith(".") && !/[\\/:\x00-\x1f]/.test(name);
}

export function assertKnownRemovals(store: CmsStore, paths: string[]) {
	if (!paths.length) return;
	const known = new Set(store.list().map((page) => page.path));
	const versions = store.db.prepare(`SELECT DISTINCT pages.path, versions.attachments FROM pages
		JOIN versions ON versions.page = pages.id WHERE attachments != '[]'`).all() as { path: string; attachments: string }[];
	for (const { path, attachments } of versions) {
		const directory = path.slice(0, path.lastIndexOf("/") + 1);
		for (const id of JSON.parse(attachments)) {
			const resource = store.resource(id);
			if (resource) known.add(directory + resource.filename);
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

	for (const page of store.list()) {
		if (!page.live) continue;
		if (!validPagePath(page.path)) throw new Error("Invalid page path " + page.path);
		const revision = store.version(page.id, page.live)!;
		add(page.path, revision.source);

		for (const id of revision.attachments) {
			const resource = store.resource(id);
			if (!resource || !validName(resource.filename)) throw new Error("Invalid page resource");
			const directory = page.path.slice(0, page.path.lastIndexOf("/") + 1);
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
