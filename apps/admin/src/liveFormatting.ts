import { syntaxTree } from "@codemirror/language";
import type { EditorState, Range } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType } from "@codemirror/view";
import { isLinkHelper, shortcodeTags } from "@cms-for-hugo/hugo/shortcode";
import { contentLinks } from "./contentLinks";
import styles from "./liveFormatting.module.css";

/** Stands for the address of a page while the cursor is in its link. */
class PageName extends WidgetType {
	constructor(readonly name: string) {
		super();
	}

	eq(other: PageName) {
		return other.name === this.name;
	}

	toDOM(view: EditorView) {
		const chip = view.dom.ownerDocument.createElement("span");
		chip.className = styles.page;
		chip.textContent = this.name;
		return chip;
	}
}

export function isCode(state: EditorState, position: number) {
	return /Code/.test(syntaxTree(state).resolveInner(position, 1).name);
}

function render(view: EditorView, pageName: (reference: string) => string) {
	const marks: Range<Decoration>[] = [];
	const chips: Range<Decoration>[] = [];
	const { state } = view;
	const { main } = state.selection;
	const active = state.doc.lineAt(main.head);
	const tree = syntaxTree(state);

	for (const range of view.visibleRanges) {
		tree.iterate({
			...range,
			enter({ name, from, to }) {
				if (name.startsWith("ATXHeading")) {
					marks.push(Decoration.line({ class: styles.heading }).range(from));
				}
				if (name === "StrongEmphasis" || name === "Emphasis") {
					const className = name === "StrongEmphasis" ? styles.bold : styles.italic;
					marks.push(Decoration.mark({ class: className }).range(from, to));
				}
				if (from >= active.from && from <= active.to) return;
				if ((name === "HeaderMark" || name === "EmphasisMark") && to > from) {
					const spaced = name === "HeaderMark" && state.sliceDoc(to, to + 1) === " ";
					marks.push(Decoration.replace({}).range(from, spaced ? to + 1 : to));
				}
			},
		});

		const text = state.sliceDoc(range.from, range.to);
		for (const link of contentLinks(text)) {
			const [start, end] = [range.from + link.start, range.from + link.end];
			if (isCode(state, start)) continue;
			const textEnd = start + 1 + link.text.length;
			marks.push(Decoration.mark({ class: styles.link }).range(start + 1, textEnd));

			const isOpen = main.from <= end && main.to >= start;
			if (!isOpen) {
				marks.push(Decoration.replace({}).range(start, start + 1), Decoration.replace({}).range(textEnd, end));
			} else if (link.reference !== undefined) {
				const widget = new PageName(pageName(link.reference));
				chips.push(Decoration.replace({ widget }).range(range.from + link.addressStart, range.from + link.addressEnd));
			}
		}

		for (const { name, start, end } of shortcodeTags(text)) {
			if (isLinkHelper(name)) continue;
			marks.push(Decoration.mark({ class: styles.shortcode }).range(range.from + start, range.from + end));
		}
	}
	return { decorations: Decoration.set([...marks, ...chips], true), chips: Decoration.set(chips, true) };
}

/** Shows Markdown with the look of its result, and its marks only where the cursor is. */
export function liveFormatting(pageName: (reference: string) => string) {
	return ViewPlugin.fromClass(
		class {
			shown;
			constructor(view: EditorView) {
				this.shown = render(view, pageName);
			}
			update({ view }: { view: EditorView }) {
				this.shown = render(view, pageName);
			}
		},
		{
			decorations: ({ shown }) => shown.decorations,
			// The cursor steps over a page's name, since the text under it is not what the person sees.
			provide: (plugin) => EditorView.atomicRanges.of((view) => view.plugin(plugin)?.shown.chips ?? Decoration.none),
		},
	);
}
