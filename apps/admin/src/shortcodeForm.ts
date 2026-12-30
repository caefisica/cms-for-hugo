import type { ShortcodeParam, ShortcodeTag } from "@cms-for-hugo/hugo/shortcode";
import type { ShortcodeModel, ShortcodeParamModel } from "./client";

/** What a person typed, by parameter name. A parameter they left alone is absent. */
export type ShortcodeValues = Record<string, string | undefined>;

function unknownParam({ name, value, quoted }: ShortcodeParam, index: number): ShortcodeParamModel {
	const boolean = value === "true" || value === "false";
	return {
		name: name ?? String(index),
		positional: name === null,
		type: boolean ? "boolean" : "text",
		quoted,
		required: false,
		example: "",
		suggestions: [],
	};
}

/** List the parameters to show: those of the tag in the text, then others that the site uses. */
export function shortcodeParams(model?: ShortcodeModel, tag?: ShortcodeTag): ShortcodeParamModel[] {
	const known = model?.params ?? [];
	if (!tag?.params.length) return known;

	const present = tag.params.map((param, index) => {
		const shown = unknownParam(param, index);
		return known.find(({ name, positional }) => name === shown.name && positional === shown.positional) ?? shown;
	});
	const absent = known.filter((param) => param.positional === present[0].positional && !present.includes(param));
	return [...present, ...absent];
}

export function shortcodeValues(tag?: ShortcodeTag): ShortcodeValues {
	return Object.fromEntries((tag?.params ?? []).map(({ name, value }, index) => [name ?? String(index), value]));
}

/** Leave out empty values, except one that was already empty and one that holds the place of a later value. */
export function shortcodeParamsFrom(
	params: ShortcodeParamModel[],
	values: ShortcodeValues,
	tag?: ShortcodeTag,
): ShortcodeParam[] {
	const before = shortcodeValues(tag);
	const written = params.map((param) => values[param.name] || before[param.name] === "");
	const last = written.findLastIndex(Boolean);

	return params.flatMap(({ name, positional, quoted }, index) => {
		if (!written[index] && !(positional && index < last)) return [];
		const original = tag?.params.find((param, place) => (param.name ?? String(place)) === name);
		return { name: positional ? null : name, value: values[name] ?? "", quoted: original?.quoted ?? quoted };
	});
}

/** Put a block on its own lines, with a blank line on each side. */
export function placeBlock(text: string, from: number, to: number, block: string) {
	if (from === to) {
		const lineEnd = text.indexOf("\n", to);
		from = to = lineEnd < 0 ? text.length : lineEnd;
	}

	const before = text.slice(0, from);
	const after = text.slice(to);
	const newlinesBefore = before.trim() ? 2 - /\n{0,2}$/.exec(before)![0].length : 0;
	const newlinesAfter = after.trim() ? 2 - /^\n{0,2}/.exec(after)![0].length : 0;
	return { from, to, insert: "\n".repeat(newlinesBefore) + block + "\n".repeat(newlinesAfter) };
}
