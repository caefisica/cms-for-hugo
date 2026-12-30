import { shortcodeTags, type PlacedShortcodeTag } from "@cms-for-hugo/hugo/shortcode";
import { isLong, reusedValues } from "./values.js";

export interface ShortcodeParamModel {
	/** A positional value is named after its index. */
	name: string;
	positional: boolean;
	type: "text" | "long" | "boolean" | "file";
	quoted: boolean;
	required: boolean;
	example: string;
	suggestions: string[];
}

export interface ShortcodeModel {
	name: string;
	percent: boolean;
	uses: number;
	/** It wraps text and needs a closing tag. */
	wraps: boolean;
	/** It sits inside a sentence instead of on a line of its own. */
	inline: boolean;
	params: ShortcodeParamModel[];
}

interface Use {
	tag: PlacedShortcodeTag;
	inline: boolean;
}

/** Hugo's own link helpers. They go inside a Markdown link, not in the text. */
const linkHelpers = new Set(["ref", "relref"]);
const fileName = /^[^@:]+\.[a-z][a-z\d]{1,4}$/i;

function most<T>(items: T[], matches: (item: T) => boolean) {
	return items.filter(matches).length > items.length / 2;
}

function paramType(values: string[]): ShortcodeParamModel["type"] {
	if (values.every((value) => value === "true" || value === "false")) return "boolean";
	if (most(values, (value) => fileName.test(value))) return "file";
	return values.some(isLong) ? "long" : "text";
}

function describeParams(uses: Use[]): ShortcodeParamModel[] {
	const filled = uses.filter(({ tag }) => tag.params.length);
	const positional = most(filled, ({ tag }) => tag.params[0].name === null);
	const found = new Map<string, { values: string[]; quoted: boolean[] }>();

	for (const { tag } of filled) {
		for (const [index, { name, value, quoted }] of tag.params.entries()) {
			if ((name === null) !== positional) continue;
			const key = name ?? String(index);
			const param = found.get(key) ?? { values: [], quoted: [] };
			param.values.push(value);
			param.quoted.push(quoted);
			found.set(key, param);
		}
	}

	return [...found].map(([name, { values, quoted }]) => ({
		name,
		positional,
		type: paramType(values),
		quoted: most(quoted, Boolean),
		required: uses.length > 2 && values.length === uses.length,
		example: values[0],
		suggestions: reusedValues(values),
	}));
}

function standsInline(source: string, { start, end }: PlacedShortcodeTag) {
	const before = source.slice(source.lastIndexOf("\n", start - 1) + 1, start);
	const lineEnd = source.indexOf("\n", end);
	const after = source.slice(end, lineEnd < 0 ? undefined : lineEnd);
	return Boolean(before.trim() || after.trim());
}

/** Describe the shortcodes that published pages use, so that an editor can fill in a form. */
export function shortcodeModels(sources: string[]): ShortcodeModel[] {
	const uses = new Map<string, Use[]>();
	const closings = new Map<string, number>();

	for (const source of sources) {
		for (const tag of shortcodeTags(source)) {
			if (linkHelpers.has(tag.name)) continue;
			if (tag.closing) {
				closings.set(tag.name, (closings.get(tag.name) ?? 0) + 1);
				continue;
			}
			const use = { tag, inline: standsInline(source, tag) };
			const known = uses.get(tag.name);
			if (known) known.push(use);
			else uses.set(tag.name, [use]);
		}
	}

	return [...uses]
		.map(([name, found]) => ({
			name,
			percent: most(found, ({ tag }) => tag.percent),
			uses: found.length,
			wraps: (closings.get(name) ?? 0) > found.length / 2,
			inline: most(found, ({ inline }) => inline),
			params: describeParams(found),
		}))
		.sort((a, b) => b.uses - a.uses);
}
