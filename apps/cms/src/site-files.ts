import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { gitBlobSha, isSiteFile } from "./export-plan.js";

/** The path and Git ID of each file that the CMS lists. */
export function readSiteFiles(site: string) {
	const files = new Map<string, string>();

	for (const folder of ["content", "static", "assets"]) {
		const root = join(site, folder);
		if (!existsSync(root)) continue;

		for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
			const absolute = join(entry.parentPath, entry.name);
			const path = relative(site, absolute).replaceAll("\\", "/");
			if (entry.isFile() && isSiteFile(path)) files.set(path, gitBlobSha(readFileSync(absolute)));
		}
	}
	return files;
}
