import { autocompletion, type Completion, type CompletionContext } from "@codemirror/autocomplete";
import { syntaxTree } from "@codemirror/language";
import type { EditorView } from "@codemirror/view";
import type { ShortcodeModel } from "./client";
import { fieldLabel } from "./fieldNames";
import { ui } from "./interfaceText";
import { placeBlock } from "./shortcodeForm";
import styles from "./slashMenu.module.css";

/** Blocks that every site has. The cursor goes to the bar, which is not written. */
const basics = [
	{ ...ui.slash.heading, glyph: "H2", template: "## |" },
	{ ...ui.slash.subheading, glyph: "H3", template: "### |" },
	{ ...ui.slash.bullets, glyph: "•", template: "- |" },
	{ ...ui.slash.numbers, glyph: "1.", template: "1. |" },
	{ ...ui.slash.quote, glyph: "”", template: "> |" },
	{ ...ui.slash.code, glyph: "{ }", template: "```\n|\n```" },
	{ ...ui.slash.divider, glyph: "—", template: "---|" },
];

const table = "| ¦ |  |\n| --- | --- |\n|  |  |";

export interface SlashActions {
	shortcodes: ShortcodeModel[];
	/** Open the media panel. Without it, the page cannot hold files. */
	onMedia?(): void;
	onLink(): void;
	onShortcode(model: ShortcodeModel): void;
}

interface SlashOption extends Completion {
	glyph: string;
	/** Other words that find this block. */
	words: string;
}

function plain(text: string) {
	return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Options whose name or other words have a word that starts with the query. Names come first. */
export function matchingOptions<Option extends { label: string; words: string }>(options: Option[], query: string) {
	const wanted = plain(query).trim();
	const starts = (text: string) => (" " + plain(text)).includes(" " + wanted);
	const named = options.filter(({ label }) => starts(label));
	return [...named, ...options.filter((option) => !named.includes(option) && starts(option.words))];
}

/** Put a block where the "/" and its query are. */
export function writeTemplate(view: EditorView, from: number, to: number, template: string, mark = "|") {
	const offset = template.indexOf(mark);
	const block = template.replace(mark, "");
	const changes = placeBlock(view.state.doc.toString(), from, to, block);
	const start = changes.from + changes.insert.indexOf(block);

	view.dispatch({ changes, selection: { anchor: start + offset }, scrollIntoView: true, userEvent: "input.complete" });
}

function slashOptions({ shortcodes, onMedia, onLink, onShortcode }: SlashActions): SlashOption[] {
	const every = { name: ui.slash.basics, rank: 0 };
	const site = { name: ui.slash.site, rank: 1 };

	/** Remove what was typed before a panel or a dialog opens. */
	const clear = (open: () => void) => (view: EditorView, _: Completion, from: number, to: number) => {
		view.dispatch({ changes: { from: from - 1, to } });
		open();
	};
	const write = (template: string, mark?: string) => (view: EditorView, _: Completion, from: number, to: number) =>
		writeTemplate(view, from - 1, to, template, mark);

	return [
		...basics.map(({ template, ...option }) => ({ ...option, section: every, apply: write(template) })),
		{ ...ui.slash.table, glyph: "▦", section: every, apply: write(table, "¦") },
		{ ...ui.slash.link, glyph: "↗", section: every, apply: clear(onLink) },
		...(onMedia ? [{ ...ui.slash.media, glyph: "↥", section: every, apply: clear(onMedia) }] : []),
		...shortcodes.map((model) => ({
			label: fieldLabel(model.name),
			words: model.name,
			glyph: "+",
			section: site,
			apply: clear(() => onShortcode(model)),
		})),
	];
}

/** What follows a "/" that starts a paragraph, or nothing if the cursor is elsewhere. */
export function slashQuery({ state, pos }: Pick<CompletionContext, "state" | "pos">) {
	const line = state.doc.lineAt(pos);
	const query = /^\/([\p{L}\d ]*)$/u.exec(state.sliceDoc(line.from, pos))?.[1];
	if (query === undefined || line.to !== pos) return;

	const block = syntaxTree(state).resolveInner(pos, -1).name;
	return block === "Paragraph" || block === "Document" ? query : undefined;
}

/** A menu of blocks that opens when a person types "/" at the start of a line. */
export function slashMenu(actions: () => SlashActions) {
	return autocompletion({
		icons: false,
		activateOnTypingDelay: 0,
		interactionDelay: 0,
		maxRenderedOptions: 60,
		tooltipClass: () => styles.menu,
		optionClass: () => styles.option,
		addToOptions: [
			{
				position: 20,
				render(option) {
					const glyph = document.createElement("span");
					glyph.className = styles.glyph;
					glyph.ariaHidden = "true";
					glyph.textContent = (option as SlashOption).glyph;
					return glyph;
				},
			},
		],
		override: [
			(context) => {
				const query = slashQuery(context);
				if (query === undefined) return null;
				const options = matchingOptions(slashOptions(actions()), query);
				return options.length ? { from: context.pos - query.length, options, filter: false } : null;
			},
		],
	});
}
