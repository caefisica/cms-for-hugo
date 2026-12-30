import { expect, test } from "bun:test";
import { shortcodeTags, writeShortcode } from "@cms-for-hugo/hugo/shortcode";
import type { ShortcodeModel } from "../src/client";
import { placeBlock, shortcodeParams, shortcodeParamsFrom, shortcodeValues } from "../src/shortcodeForm";
import { shortcodeModels } from "../../cms/src/shortcodes";

const [pdf, cite] = shortcodeModels([
	'{{< pdf file="a.pdf" title="A" open=true >}}\n{{< pdf file="b.pdf" title="B" >}}\n{{< pdf file="c.pdf" title="C" >}}',
	'Text {{< cite "one" "two" >}}.',
]);

function edit(text: string, model: ShortcodeModel | undefined, changes: Record<string, string>) {
	const [tag] = shortcodeTags(text);
	const params = shortcodeParams(model, tag);
	return writeShortcode({ ...tag, params: shortcodeParamsFrom(params, { ...shortcodeValues(tag), ...changes }, tag) });
}

test("a site's pages teach the form its fields", () => {
	expect(pdf.params.map(({ name, type, required, quoted }) => [name, type, required, quoted])).toEqual([
		["file", "file", true, true],
		["title", "text", true, true],
		["open", "boolean", false, false],
	]);
	expect([pdf.inline, cite.inline]).toEqual([false, true]);
});

test("an edit changes one value and keeps how the others are written", () => {
	expect(edit('{{< pdf file="a.pdf" pages=3 note="" >}}', pdf, { open: "true" })).toBe(
		'{{< pdf file="a.pdf" pages=3 note="" open=true >}}',
	);
	expect(edit('{{< pdf file="a.pdf" title="A" >}}', pdf, { title: "" })).toBe('{{< pdf file="a.pdf" >}}');
	expect(edit('{{< cite "one" "two" >}}', cite, { "0": "" })).toBe('{{< cite "" "two" >}}');
	expect(edit('{{< other size="2" >}}', undefined, { size: "3" })).toBe('{{< other size="3" >}}');
});

test("a block lands between paragraphs, not inside one", () => {
	const text = "First line\nsecond line\n\nLast";
	const { from, to, insert } = placeBlock(text, 14, 14, "BLOCK");
	expect(text.slice(0, from) + insert + text.slice(to)).toBe("First line\nsecond line\n\nBLOCK\n\nLast");
	expect(placeBlock("", 0, 0, "BLOCK").insert).toBe("BLOCK");
});
