import { createHash } from "node:crypto";
import { stringify as stringifyYaml } from "yaml";
import { portableTextToMarkdown } from "./markdown.js";

export interface OutputFile {
	path: string;
	content: string | Uint8Array;
}

export interface MaterializedResource {
	filename: string;
	content: string;
	encoding?: "utf8" | "base64";
	field?: string;
}

export interface MaterializedContentItem {
	id: string;
	collection: string;
	slug: string | null;
	status: string;
	data: Record<string, unknown>;
	resources?: MaterializedResource[];
	source?: { path: string; markdown?: string };
}

export interface CollectionMaterialization {
	collection: string;
	section?: string;
	layout?: "file" | "leaf-bundle";
	bodyField?: string;
	resourceFields?: string[];
}

export interface MaterializeOptions {
	collections: CollectionMaterialization[];
	manifestPath?: string;
	mappingVersion?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function assertSafeName(value: string, kind: string): string {
	if (!value || value.includes("/") || value.includes("\\") || value === "." || value === ".." || value.includes("\0")) {
		throw new Error(`Unsafe ${kind}: ${JSON.stringify(value)}`);
	}
	return value;
}

function frontMatterValue(value: unknown): unknown {
	if (value === undefined) return undefined;
	if (value === null || typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
	if (Array.isArray(value)) return value.map(frontMatterValue).filter((item) => item !== undefined);
	if (isRecord(value)) {
		const output: Record<string, unknown> = {};
		for (const [key, nested] of Object.entries(value)) {
			const converted = frontMatterValue(nested);
			if (converted !== undefined) output[key] = converted;
		}
		return output;
	}
	return undefined;
}

export function hugoMarkdown(frontMatter: Record<string, unknown>, body: string): string {
	const yaml = stringifyYaml(frontMatter, { sortMapEntries: false }).trimEnd();
	return `---\n${yaml}\n---\n\n${body.trimEnd()}\n`;
}

function itemFrontMatter(item: MaterializedContentItem, bodyField: string, resourceFields: Set<string>): Record<string, unknown> {
	const output: Record<string, unknown> = {};
	const data = item.data;
	if (typeof data.title === "string") output.title = data.title;
	if (typeof data.description === "string") output.description = data.description;
	if (typeof data.date === "string") output.date = data.date;
	output.draft = false;
	if (typeof data.weight === "number") output.weight = data.weight;

	const reserved = new Set(["title", "description", "date", "draft", "weight", bodyField, ...resourceFields]);
	for (const key of Object.keys(data).sort()) {
		if (reserved.has(key)) continue;
		const value = frontMatterValue(data[key]);
		if (value !== undefined) output[key] = value;
	}
	return output;
}

function contentPath(collection: CollectionMaterialization, item: MaterializedContentItem, hasResources: boolean): { directory: string; markdownPath: string } {
	if (item.source) {
		const parts = item.source.path.split("/");
		for (const part of parts) assertSafeName(part, "path component");
		if (parts[0] !== "content" || !/\.(md|markdown)$/.test(item.source.path)) throw new Error("Invalid Hugo source path");
		return { directory: parts.slice(0, -1).join("/"), markdownPath: item.source.path };
	}

	const section = assertSafeName(collection.section ?? collection.collection, "section");
	const slug = assertSafeName(item.slug ?? item.id, "slug");
	const layout = collection.layout ?? "file";
	if (layout === "leaf-bundle" || hasResources) {
		const directory = `content/${section}/${slug}`;
		return { directory, markdownPath: `${directory}/index.md` };
	}
	return { directory: `content/${section}`, markdownPath: `content/${section}/${slug}.md` };
}

export function materializeHugo(items: MaterializedContentItem[], options: MaterializeOptions): OutputFile[] {
	const collections = new Map(options.collections.map((collection) => [collection.collection, collection]));
	const files = new Map<string, OutputFile>();
	function addFile(path: string, file: OutputFile): void {
		if (files.has(path)) throw new Error("Duplicate Hugo output: " + path);
		files.set(path, file);
	}

	for (const item of items) {
		if (item.status !== "published") continue;
		const collection = collections.get(item.collection);
		if (!collection) throw new Error(`No Hugo materialization configured for collection "${item.collection}"`);
		const bodyField = collection.bodyField ?? "body";
		const resourceFields = new Set(collection.resourceFields ?? []);
		const resources = item.resources ?? [];
		const { directory, markdownPath } = contentPath(collection, item, resources.length > 0);
		const body = portableTextToMarkdown(item.data[bodyField]);
		const frontMatter = itemFrontMatter(item, bodyField, resourceFields);
		const content = item.source?.markdown ?? hugoMarkdown(frontMatter, body);
		addFile(markdownPath, { path: markdownPath, content });

		for (const resource of resources) {
			const filename = assertSafeName(resource.filename, "resource filename");
			const path = `${directory}/${filename}`;
			addFile(path, {
				path,
				content: resource.encoding === "base64" ? Uint8Array.from(Buffer.from(resource.content, "base64")) : resource.content,
			});
		}
	}

	const manifestPath = options.manifestPath ?? ".cms-for-hugo/export-manifest.json";
	const manifest: ExportManifest = {
		version: 1,
		mappingVersion: options.mappingVersion ?? 1,
		files: Object.fromEntries(
			[...files.values()]
				.sort((a, b) => a.path.localeCompare(b.path))
				.map((file) => [file.path, hashContent(file.content)]),
		),
	};
	files.set(manifestPath, { path: manifestPath, content: `${JSON.stringify(manifest, null, 2)}\n` });
	return [...files.values()].sort((a, b) => a.path.localeCompare(b.path));
}

export function hashContent(content: string | Uint8Array): string {
	return createHash("sha256").update(content).digest("hex");
}

export interface ExportManifest {
	version: 1;
	mappingVersion: number;
	files: Record<string, string>;
}
