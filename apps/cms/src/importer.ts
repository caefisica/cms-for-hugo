import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, extname, join, relative } from "node:path";
import { parseHugoMarkdown } from "@cms-for-hugo/hugo";
import type { CmsStore } from "./store.js";

export interface ImportedHugoEntry {
	slug: string;
	path: string;
	resources: string[];
}

function walkMarkdown(directory: string): string[] {
	if (!statSync(directory, { throwIfNoEntry: false })?.isDirectory()) return [];
	const paths: string[] = [];

	for (const name of readdirSync(directory)) {
		const path = join(directory, name);
		const stat = statSync(path);
		if (stat.isDirectory()) paths.push(...walkMarkdown(path));
		else if (stat.isFile() && extname(name) === ".md" && name !== "_index.md") paths.push(path);
	}
	return paths;
}

function slugForMarkdown(contentRoot: string, path: string): { slug: string; leaf: boolean } {
	const filename = basename(path);
	const parent = dirname(path);
	if (filename === "index.md" && parent !== contentRoot) return { slug: basename(parent), leaf: true };
	return { slug: filename.slice(0, -extname(filename).length), leaf: false };
}

function mediaIdForResource(store: CmsStore, path: string): string {
	const filename = basename(path);
	const content = new Uint8Array(readFileSync(path));
	const existing = store
		.listMedia()
		.find(
			(media) =>
				media.filename === filename &&
				media.size === content.byteLength &&
				Buffer.compare(Buffer.from(media.data), Buffer.from(content)) === 0,
		);
	if (existing) return existing.id;

	return store
		.createMedia({ filename, mimeType: extname(filename) === ".pdf" ? "application/pdf" : "application/octet-stream", data: content })
		.id;
}

function importResourceFiles(store: CmsStore, directory: string): { resources: string[]; pdfMediaId: string | null } {
	const resources: string[] = [];
	let pdfMediaId: string | null = null;

	for (const name of readdirSync(directory).sort()) {
		const path = join(directory, name);
		if (!statSync(path).isFile() || name === "index.md" || name.startsWith(".")) continue;
		resources.push(name);
		if (extname(name).toLowerCase() === ".pdf" && !pdfMediaId) pdfMediaId = mediaIdForResource(store, path);
	}
	return { resources, pdfMediaId };
}

export function importHugoPosts(store: CmsStore, hugoSiteDir: string): ImportedHugoEntry[] {
	const contentRoot = join(hugoSiteDir, "content", "posts");
	const imported: ImportedHugoEntry[] = [];

	for (const path of walkMarkdown(contentRoot)) {
		const { slug, leaf } = slugForMarkdown(contentRoot, path);
		const parsed = parseHugoMarkdown(readFileSync(path, "utf8"));
		const resourceImport = leaf ? importResourceFiles(store, dirname(path)) : { resources: [], pdfMediaId: null };
		const data: Record<string, unknown> = { ...parsed.frontMatter, body: parsed.bodyPortableText };
		if (resourceImport.pdfMediaId) data.pdf = resourceImport.pdfMediaId;

		const existing = store.findContentBySlug("posts", slug);
		const item = existing
			? store.updateContent("posts", existing.id, { slug, data })
			: store.createContent("posts", { slug, data, status: "published" });
		if (!item.liveRevisionId) store.publishContent("posts", item.id);

		imported.push({ slug, path: relative(hugoSiteDir, path), resources: resourceImport.resources });
	}
	return imported;
}
