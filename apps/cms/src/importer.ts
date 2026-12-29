import { readdirSync, readFileSync, lstatSync } from "node:fs";
import { basename, dirname, extname, join, relative } from "node:path";
import { parseHugoMarkdown } from "@cms-for-hugo/hugo";
import { targetManifest } from "./exporter.js";
import type { CmsStore } from "./store.js";

export interface ImportedHugoEntry {
	slug: string;
	path: string;
	resources: string[];
}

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

function identifyPage(path: string) {
	const parts = path.split("/");
	const collection = parts.length > 1 ? parts.shift()! : "root";
	const leaf = parts.length > 1 && parts.at(-1) === "index.md";
	const slug = leaf ? parts.slice(0, -1).join("/") : parts.join("/").slice(0, -3);
	return { collection, slug, leaf };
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

function resourceNames(directory: string): string[] {
	return readdirSync(directory, { withFileTypes: true })
		.filter((entry) => entry.isFile() && entry.name !== "index.md" && !entry.name.startsWith("."))
		.map((entry) => entry.name)
		.sort();
}

export function importHugoContent(store: CmsStore, hugoSiteDir: string): ImportedHugoEntry[] {
	const contentRoot = join(hugoSiteDir, "content");
	const knownPaths = store.hugoSourcePaths();
	const managed = targetManifest(hugoSiteDir)?.files ?? {};
	const imported: ImportedHugoEntry[] = [];

	for (const path of walkMarkdown(contentRoot)) {
		const relativePath = relative(contentRoot, path).replaceAll("\\", "/");
		const sourcePath = "content/" + relativePath;
		const { collection, slug, leaf } = identifyPage(relativePath);
		const resources = leaf ? resourceNames(dirname(path)) : [];
		imported.push({ slug, path: sourcePath, resources });
		if (knownPaths.has(sourcePath)) continue;

		const markdown = readFileSync(path, "utf8");
		const parsed = parseHugoMarkdown(markdown);
		const data: Record<string, unknown> = { ...parsed.frontMatter, body: parsed.bodyPortableText };
		const pdf = resources.find((name) => extname(name).toLowerCase() === ".pdf");
		if (pdf && collection === "posts") data.pdf = mediaIdForResource(store, join(dirname(path), pdf));

		if (!store.getCollection(collection)) {
			store.createCollection({ slug: collection, label: collection });
			store.createField(collection, { slug: "title", label: "Title", type: "string" });
			store.createField(collection, { slug: "body", label: "Body", type: "portableText" });
		}

		const existing = store.findContentBySlug(collection, slug);
		if (existing && managed[sourcePath] && !store.hugoSource(existing)) continue;
		if (existing) throw new Error("Conflicting Hugo page: " + sourcePath);

		const item = store.createContent(collection, { slug, data, status: "published" });
		store.recordHugoSource(item, sourcePath, markdown);
	}
	return imported;
}
