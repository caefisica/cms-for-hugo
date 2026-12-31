import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { ensureSyntaxTree, syntaxTree } from "@codemirror/language";
import { EditorState, StateField } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, type Command, type DecorationSet } from "@codemirror/view";

/** A line that ends a block of its own: a tag, a table row, a formula or a forced break. */
const ENDS_BLOCK = /(?:[>}|\\]|\$\$|\\\]| {2})$/;
/** A line that starts one: a tag, attributes, a definition, a quote, a table row or either end of a formula. */
const STARTS_BLOCK = /^(?:[{:<>|]|\$\$|\\[[\]]|\\(?:begin|end)\{)/;

const CLOSED_FORMULA = /\$\$[^]*?\$\$|\\\[[^]*?\\\]|\\begin\{([^}]*)\}[^]*?\\end\{\1\}/g;
const OPEN_FORMULA = /\$\$|\\\[|\\begin\{/;

function endsInFormula(text: string) {
	return OPEN_FORMULA.test(text.replace(CLOSED_FORMULA, ""));
}

/** The line breaks that Hugo shows as a space, each with the indent of the next line. */
export function wrappedLineBreaks(state: EditorState, tree = syntaxTree(state)) {
	const breaks: { from: number; to: number }[] = [];

	tree.iterate({
		enter({ name, from, to }) {
			if (name !== "Paragraph") return;
			const text = state.sliceDoc(from, to);

			for (const { index, 0: gap } of text.matchAll(/\n[ \t]*/g)) {
				const before = text.slice(0, index);
				const after = text.slice(index + gap.length);
				if (ENDS_BLOCK.test(before) || STARTS_BLOCK.test(after) || endsInFormula(before)) continue;
				breaks.push({ from: from + index, to: from + index + gap.length });
			}
			return false;
		},
	});
	return breaks;
}

/** The text with each paragraph on one line, as the canvas shows it. */
export function withoutWrapping(text: string) {
	const state = EditorState.create({ doc: text, extensions: markdown({ base: markdownLanguage }) });
	const tree = ensureSyntaxTree(state, text.length, 1000) ?? syntaxTree(state);
	const joined = wrappedLineBreaks(state, tree).map(({ from, to }) => ({ from, to, insert: " " }));
	return state.update({ changes: joined }).state.doc.toString();
}

class Space extends WidgetType {
	eq() {
		return true;
	}
	toDOM() {
		const space = document.createElement("span");
		space.textContent = " ";
		// The canvas keeps spaces, which would indent a line that starts with this one.
		space.style.whiteSpace = "normal";
		return space;
	}
}

const space = Decoration.replace({ widget: new Space() });

function joinLines(state: EditorState) {
	return Decoration.set(wrappedLineBreaks(state).map(({ from, to }) => space.range(from, to)));
}

/** Shows a paragraph as the site does when its source is wrapped at a fixed width. The source stays as it is. */
export const joinWrappedLines = StateField.define<DecorationSet>({
	create: joinLines,
	update(joined, { startState, state, docChanged }) {
		// The parser works in the background, so a long page gets the rest of its tree later.
		return docChanged || syntaxTree(startState) !== syntaxTree(state) ? joinLines(state) : joined;
	},
	provide: (field) => [
		EditorView.decorations.from(field),
		EditorView.atomicRanges.of((view) => view.state.field(field)),
	],
});

/** One line break would only show as a space, so Enter in a paragraph leaves a blank line. */
export const startParagraph: Command = ({ state, dispatch }) => {
	const { from } = state.selection.main;
	let block = syntaxTree(state).resolveInner(from, -1);
	while (block.parent && block.name !== "Paragraph") block = block.parent;
	if (block.parent?.name !== "Document" || endsInFormula(state.sliceDoc(block.from, from))) return false;

	dispatch(state.update(state.replaceSelection("\n\n"), { scrollIntoView: true, userEvent: "input" }));
	return true;
};
