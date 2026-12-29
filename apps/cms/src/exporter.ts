import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
	hashContent,
	materializeHugo,
	parseExportManifest,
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

const MANIFEST_PATH = ".cms-for-hugo/export-manifest.json";

function readIfExists(path: string): Uint8Array | undefined {
	if (!existsSync(path)) return undefined;
	return new Uint8Array(readFileSync(path));
}

function readManifestFiles(targetDir: string, manifest: ExportManifest): Map<string, Uint8Array> {
	const files = new Map<string, Uint8Array>();
	for (const path of Object.keys(manifest.files)) {
		const content = readIfExists(join(targetDir, path));
		if (content !== undefined) files.set(path, content);
	}
	return files;
}

function assertNoExternalEdits(targetDir: string, previousManifest: ExportManifest | null): void {
	if (!previousManifest) return;
	const actual = readManifestFiles(targetDir, previousManifest);
	const result = reconcileExport(previousManifest, actual);
	if (result.modified.length > 0 || result.missing.length > 0) {
		throw new ExternalEditConflict(result.modified, result.missing);
	}
}

function writeFiles(targetDir: string, files: OutputFile[]): void {
	for (const file of files) {
		const destination = join(targetDir, file.path);
		mkdirSync(dirname(destination), { recursive: true });
		writeFileSync(destination, file.content);
	}
}

function removeStaleFiles(targetDir: string, previousManifest: ExportManifest | null, nextFiles: OutputFile[]): void {
	if (!previousManifest) return;
	const nextPaths = new Set(nextFiles.map((file) => file.path));
	for (const [path, expectedHash] of Object.entries(previousManifest.files)) {
		if (nextPaths.has(path)) continue;
		const destination = join(targetDir, path);
		const current = readIfExists(destination);
		if (current && hashContent(current) === expectedHash) rmSync(destination);
	}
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
		resources: store.mediaForContent(item),
	}));
	return materializeHugo(items, { collections, manifestPath: MANIFEST_PATH });
}

export function assertHugoTargetClean(targetDir: string): void {
	const manifestFile = join(targetDir, MANIFEST_PATH);
	const previousManifest = existsSync(manifestFile) ? parseExportManifest(readFileSync(manifestFile, "utf8")) : null;
	assertNoExternalEdits(targetDir, previousManifest);
}

export function exportStoreToHugo(store: CmsStore, targetDir: string): OutputFile[] {
	const manifestFile = join(targetDir, MANIFEST_PATH);
	const previousManifest = existsSync(manifestFile) ? parseExportManifest(readFileSync(manifestFile, "utf8")) : null;
	assertNoExternalEdits(targetDir, previousManifest);
	const files = materializeStore(store);
	writeFiles(targetDir, files);
	removeStaleFiles(targetDir, previousManifest, files);
	return files;
}
