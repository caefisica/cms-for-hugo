import { expect, test } from "bun:test";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorState } from "@codemirror/state";
import { matchingOptions, slashQuery } from "../src/slashMenu";

/** The query at the bar, which is not part of the text. */
function queryIn(text: string) {
	const pos = text.indexOf("|");
	const doc = text.replace("|", "");
	return slashQuery({ state: EditorState.create({ doc, extensions: markdown({ base: markdownLanguage }) }), pos });
}

test("a slash opens the menu only where a block can start", () => {
	expect(queryIn("/|")).toBe("");
	expect(queryIn("Text\n\n/lista num|\n\nMore")).toBe("lista num");
	expect(queryIn("and/or|")).toBeUndefined();
	expect(queryIn("/home/user|")).toBeUndefined();
	expect(queryIn("```\n/|\n```")).toBeUndefined();
});

test("a block is found without accents, by its name before its other words", () => {
	const code = { label: "Código", words: "code" };
	const list = { label: "Lista numerada", words: "ol" };
	const quote = { label: "Cita", words: "codigo de honor" };
	expect(matchingOptions([quote, list, code], "codi")).toEqual([code, quote]);
	expect(matchingOptions([quote, list, code], "num")).toEqual([list]);
	expect(matchingOptions([quote, list, code], "zz")).toEqual([]);
});
