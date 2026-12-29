import { parse as parseYaml } from "yaml";
import { markdownToPortableText } from "./markdown.js";

export interface ImportedHugoMarkdown {
	frontMatter: Record<string, unknown>;
	bodyMarkdown: string;
	bodyPortableText: Array<Record<string, unknown>>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function parseHugoMarkdown(source: string): ImportedHugoMarkdown {
	const match = source.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
	if (!match) {
		return {
			frontMatter: {},
			bodyMarkdown: source,
			bodyPortableText: markdownToPortableText(source),
		};
	}
	const parsed: unknown = parseYaml(match[1]);
	const bodyMarkdown = source.slice(match[0].length).replace(/^\r?\n/, "");
	return {
		frontMatter: isRecord(parsed) ? parsed : {},
		bodyMarkdown,
		bodyPortableText: markdownToPortableText(bodyMarkdown),
	};
}
