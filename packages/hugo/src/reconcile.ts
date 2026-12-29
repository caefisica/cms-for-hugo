import { hashContent, type ExportManifest } from "./materialize.js";

export interface ReconcileResult {
	unchanged: string[];
	modified: string[];
	missing: string[];
}

export function reconcileExport(manifest: ExportManifest, actualFiles: ReadonlyMap<string, string | Uint8Array>): ReconcileResult {
	const result: ReconcileResult = { unchanged: [], modified: [], missing: [] };
	for (const [path, expectedHash] of Object.entries(manifest.files).sort(([a], [b]) => a.localeCompare(b))) {
		const content = actualFiles.get(path);
		if (content === undefined) result.missing.push(path);
		else if (hashContent(content) === expectedHash) result.unchanged.push(path);
		else result.modified.push(path);
	}
	return result;
}

export function parseExportManifest(source: string): ExportManifest {
	const parsed: unknown = JSON.parse(source);
	if (
		typeof parsed !== "object" ||
		parsed === null ||
		(parsed as ExportManifest).version !== 1 ||
		typeof (parsed as ExportManifest).files !== "object"
	) {
		throw new Error("Invalid cms-for-hugo export manifest");
	}
	return parsed as ExportManifest;
}
