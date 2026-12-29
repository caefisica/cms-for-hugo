import { readdirSync, readFileSync, lstatSync } from "node:fs";
import { extname, join, relative } from "node:path";
import { validPagePath } from "./export-plan.js";
import type { CmsStore } from "./store.js";

export interface ImportedHugoEntry { path: string }

function walkMarkdown(directory: string): string[] {
	if (!lstatSync(directory, { throwIfNoEntry: false })?.isDirectory()) return [];
	const paths: string[] = [];

	for (const name of readdirSync(directory)) {
		const path = join(directory, name);
		const stat = lstatSync(path);
		if (stat.isDirectory()) paths.push(...walkMarkdown(path));
		else if (stat.isFile() && extname(name) === ".md") paths.push(path);
	}
	return paths;
}

export function importHugoContent(store: CmsStore, site: string): ImportedHugoEntry[] {
	const known = new Set(store.list().map((page) => page.path));
	const pages = walkMarkdown(join(site, "content")).map((file) => ({
		path: relative(site, file).replaceAll("\\", "/"),
		file,
	}));

	for (const { path } of pages) {
		if (!validPagePath(path)) throw new Error("Unsupported page path " + path);
	}
	for (const { path, file } of pages) {
		if (!known.has(path)) store.create(path, readFileSync(file, "utf8"), true);
	}
	return pages.map(({ path }) => ({ path }));
}
