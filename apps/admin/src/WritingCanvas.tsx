import { useRef } from "react";
import CodeMirror, { type ReactCodeMirrorRef } from "@uiw/react-codemirror";
import { markdown } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { Decoration, EditorView, ViewPlugin } from "@codemirror/view";
import type { Range } from "@codemirror/state";
import { TextB, TextItalic, TextHTwo, LinkSimple, ListBullets, Quotes, Code } from "@phosphor-icons/react";
import styles from "./WritingCanvas.module.css";

function renderMarks(view: EditorView) {
	const marks: Range<Decoration>[] = [];
	const { state } = view;
	const active = state.doc.lineAt(state.selection.main.head);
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
					marks.push(Decoration.replace({}).range(from, to));
				}
			},
		});
	}
	return Decoration.set(marks, true);
}

const liveFormatting = ViewPlugin.fromClass(
	class {
		decorations;
		constructor(view: EditorView) {
			this.decorations = renderMarks(view);
		}
		update({ view }: { view: EditorView }) {
			this.decorations = renderMarks(view);
		}
	},
	{ decorations: (plugin) => plugin.decorations },
);

const extensions = [
	markdown(),
	EditorView.lineWrapping,
	liveFormatting,
	EditorView.contentAttributes.of({ "aria-label": "Article body" }),
];
const tools = [
	{ label: "Heading", Icon: TextHTwo, start: "## " },
	{ label: "Bold", Icon: TextB, start: "**", end: "**" },
	{ label: "Italic", Icon: TextItalic, start: "*", end: "*" },
	{ label: "Link", Icon: LinkSimple, start: "[", end: "](https://)" },
	{ label: "Bulleted list", Icon: ListBullets, start: "- " },
	{ label: "Quote", Icon: Quotes, start: "> " },
	{ label: "Code", Icon: Code, start: "`", end: "`" },
];

interface Props {
	body: string;
	busy: boolean;
	onChange(text: string): void;
}

export function WritingCanvas({ body, busy, onChange }: Props) {
	const editor = useRef<ReactCodeMirrorRef>(null);

	function format(start: string, end?: string) {
		const view = editor.current?.view;
		if (!view || busy) return;
		const { from, to } = view.state.selection.main;
		const anchor = end ? from : view.state.doc.lineAt(from).from;
		const selection = view.state.sliceDoc(anchor, to);

		view.dispatch({
			changes: { from: anchor, to, insert: start + selection + (end ?? "") },
			selection: { anchor: from + start.length, head: to + start.length },
		});
		view.focus();
	}

	return (
		<section className={styles.canvas}>
			<div className={styles.tools} role="group" aria-label="Text formatting">
				{tools.map(({ label, Icon, start, end }) => (
					<button
						key={label}
						aria-label={label}
						title={label}
						disabled={busy}
						onMouseDown={(event) => event.preventDefault()}
						onClick={() => format(start, end)}
					>
						<Icon size={19} />
					</button>
				))}
			</div>
			<CodeMirror
				ref={editor}
				extensions={extensions}
				basicSetup={{
					lineNumbers: false,
					foldGutter: false,
					highlightActiveLine: false,
					syntaxHighlighting: false,
					autocompletion: false,
				}}
				value={body.replaceAll("\r\n", "\n")}
				readOnly={busy}
				onChange={onChange}
				minHeight="48dvh"
				placeholder="Start writing…"
			/>
		</section>
	);
}
