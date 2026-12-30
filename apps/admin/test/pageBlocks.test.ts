import { expect, test } from "bun:test";
import { splitBlocks } from "../src/pageBlocks";
import { placeOfLetter } from "../src/pageFrame";

const texts = (body: string) => splitBlocks(body).map(({ text }) => text);

test("what Hugo renders as one stays one block, even with blank lines inside", () => {
	const note = '{{< note "Rule" >}}\n\nRead **twice**.\n\n{{< /note >}}';
	const details = "<details>\n<summary>More</summary>\n\nHidden.\n\n</details>";
	const formula = "$$\na = b\n\nc = d\n$$";
	const code = "```html\n<div>\n\n{{< note >}}\n```";
	const list = "1. One\n\n   Still one.\n\n2. Two";

	expect(texts(["## Title", note, details, formula, code, list, "Last."].join("\n\n"))).toEqual([
		"## Title",
		note,
		details,
		formula,
		code,
		list,
		"Last.",
	]);
});

test("a tag without its pair leaves the blocks after it apart", () => {
	expect(texts("<div>\n\nFirst.\n\nSecond.")).toEqual(["<div>", "First.", "Second."]);
});

test("a click finds its place in the Markdown, past the marks that visitors do not see", () => {
	const text = "Go to the **big** [site](https://example.org) now";
	expect(placeOfLetter(text, "Gotothebig".length)).toBe(text.indexOf("** ["));
	expect(placeOfLetter(text, "Gotothebigsi".length)).toBe(text.indexOf("te]"));
	expect(placeOfLetter("## Title", 0)).toBe(3);
});
