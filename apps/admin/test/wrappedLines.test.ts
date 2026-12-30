import { expect, test } from "bun:test";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState, type Transaction } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import { startParagraph, wrappedLineBreaks } from "../src/wrappedLines";

function editorState(doc: string, cursor = 0) {
	return EditorState.create({
		doc,
		selection: { anchor: cursor },
		extensions: markdown({ base: markdownLanguage }),
	});
}

/** The text as the canvas shows it. */
function shown(doc: string) {
	const breaks = wrappedLineBreaks(editorState(doc));
	return breaks.reduceRight((text, { from, to }) => text.slice(0, from) + " " + text.slice(to), doc);
}

test("a wrapped paragraph reads as one, also inside a list", () => {
	expect(shown("One\ntwo **bold\ntext**.\n\nNext\none.")).toBe("One two **bold text**.\n\nNext one.");
	expect(shown("1. **First**\n\n   A long\n   answer.\n2. Second")).toBe(
		"1. **First**\n\n   A long answer.\n2. Second",
	);
});

test("lines that Hugo keeps apart stay apart", () => {
	for (const text of [
		"# Title\nText",
		"- one\n- two",
		"> a\n> b",
		"| a | b |\n| - | - |\n| 1 | 2 |",
		"```\ncode\nmore\n```",
		"{{< details >}}\nInside\n{{< /details >}}",
		"![Lab](lab.png)\n{.wide}",
		"Term\n: Meaning",
		"Forced  \nbreak\\\nhere",
		"$$\nx = 1\ny = 2\n$$",
		"\\[\nx = 1\n+ 2\n\\]",
		"\\begin{aligned}\nx\ny\n\\end{aligned}",
	])
		expect(shown(text)).toBe(text);
});

test("Enter leaves a blank line in a paragraph and nowhere else", () => {
	function enter(doc: string, cursor: number) {
		let state = editorState(doc, cursor);
		const view = { state, dispatch: (transaction: Transaction) => (state = transaction.state) };
		startParagraph(view as unknown as EditorView);
		return state.doc.toString();
	}
	expect(enter("One two", 3)).toBe("One\n\n two");
	expect(enter("One", 3)).toBe("One\n\n");
	expect(enter("# One", 5)).toBe("# One");
	expect(enter("- One", 5)).toBe("- One");
	expect(enter("$$\nx", 4)).toBe("$$\nx");
});
