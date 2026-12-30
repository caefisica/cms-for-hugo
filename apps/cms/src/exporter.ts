import { lstatSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { hashContent, parseExportManifest, type ExportManifest, type OutputFile } from "@cms-for-hugo/hugo";
import { ExternalEditConflict, assertKnownRemovals, assertManifestUnchanged, MANIFEST_PATH, materializeStore, staleOutputPaths } from "./export-plan.js";
import { gitBlobSha } from "./site-files.js";
import type { CmsStore } from "./store.js";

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

function writeFiles(targetDir: string, files: OutputFile[]): void {
	for (const file of files) {
		const destination = join(targetDir, file.path);
		const current = readIfExists(destination);
		if (current && Buffer.from(current).equals(Buffer.from(file.content))) continue;

		mkdirSync(dirname(destination), { recursive: true });
		writeFileSync(destination, file.content);
	}
}

function removeStaleFiles(targetDir: string, previousManifest: ExportManifest | null, nextFiles: OutputFile[]): void {
	for (const path of staleOutputPaths(previousManifest, nextFiles)) {
		const destination = join(targetDir, path);
		const current = readIfExists(destination);
		if (current && previousManifest && hashContent(current) === previousManifest.files[path]) rmSync(destination);
	}
}

function targetManifest(targetDir: string): ExportManifest | null {
	const manifestFile = join(targetDir, MANIFEST_PATH);
	return existsSync(manifestFile) ? parseExportManifest(readFileSync(manifestFile, "utf8")) : null;
}

export function assertHugoTargetClean(targetDir: string): void {
	const previousManifest = targetManifest(targetDir);
	if (!previousManifest) return;
	assertManifestUnchanged(previousManifest, readManifestFiles(targetDir, previousManifest));
}

export function exportStoreToHugo(store: CmsStore, targetDir: string): OutputFile[] {
	const previousManifest = targetManifest(targetDir);
	if (previousManifest) assertManifestUnchanged(previousManifest, readManifestFiles(targetDir, previousManifest));
	const files = materializeStore(store);
	assertKnownRemovals(store, staleOutputPaths(previousManifest, files));
	const siteFiles = new Map(store.gitFiles().map(({ path, sha }) => [path, sha]));
	for (const file of files) {
		let current = targetDir;
		for (const part of file.path.split("/")) {
			current = join(current, part);
			if (lstatSync(current, { throwIfNoEntry: false })?.isSymbolicLink()) {
				throw new ExternalEditConflict([file.path], []);
			}
		}
		if (file.path === MANIFEST_PATH || previousManifest?.files[file.path]) continue;
		const existing = readIfExists(current);
		if (!existing || hashContent(existing) === hashContent(file.content)) continue;
		// The editor saw this version of the file in the page's folder and chose to replace it.
		if (siteFiles.get(file.path) !== gitBlobSha(existing)) throw new ExternalEditConflict([file.path], []);
	}

	writeFiles(targetDir, files);
	removeStaleFiles(targetDir, previousManifest, files);
	return files;
}
