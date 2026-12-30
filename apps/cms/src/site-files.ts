import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { validFilePath } from "./export-plan.js";

/** The ID that Git gives to a file with this content. */
export function gitBlobSha(content: Uint8Array) {
	return createHash("sha1").update(`blob ${content.length}\0`).update(content).digest("hex");
}

/** The path and Git ID of each file under content/ that is not a page. */
export function readSiteFiles(site: string) {
	const files = new Map<string, string>();
	const content = join(site, "content");
	if (!existsSync(content)) return files;

	for (const entry of readdirSync(content, { recursive: true, withFileTypes: true })) {
		const absolute = join(entry.parentPath, entry.name);
		const path = relative(site, absolute).replaceAll("\\", "/");
		if (entry.isFile() && validFilePath(path)) files.set(path, gitBlobSha(readFileSync(absolute)));
	}
	return files;
}
