import { useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { useQuery } from "@tanstack/react-query";
import CodeMirror, { type ReactCodeMirrorRef, type ViewUpdate } from "@uiw/react-codemirror";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { syntaxTree } from "@codemirror/language";
import { Decoration, EditorView, keymap, ViewPlugin } from "@codemirror/view";
import { Prec, type Extension, type Range } from "@codemirror/state";
import { createPortal } from "react-dom";
import {
	TextB,
	TextItalic,
	TextHTwo,
	LinkSimple,
	ListBullets,
	Quotes,
	Code,
	Image,
	PencilSimple,
	Plus,
} from "@phosphor-icons/react";
import {
	shortcodeTags,
	writeShortcode,
	type PlacedShortcodeTag,
	type ShortcodeTag,
} from "@cms-for-hugo/hugo/shortcode";
import { Button } from "./Button";
import type { ShortcodeModel } from "./client";
import { fieldLabel } from "./fieldNames";
import { shortcodesQuery } from "./queries";
import { ShortcodeDialog } from "./ShortcodeDialog";
import { placeBlock } from "./shortcodeForm";
import { useDark } from "./theme";
import { slashMenu, type SlashActions } from "./slashMenu";
import { joinWrappedLines, startParagraph } from "./wrappedLines";
import { ui } from "./interfaceText";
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

		for (const { start, end } of shortcodeTags(state.sliceDoc(range.from, range.to))) {
			marks.push(Decoration.mark({ class: styles.shortcode }).range(range.from + start, range.from + end));
		}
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
	// Its own Enter key goes first, since it continues lists and quotes.
	markdown({ base: markdownLanguage }),
	Prec.high(keymap.of([{ key: "Enter", run: startParagraph }])),
	EditorView.lineWrapping,
	joinWrappedLines,
	liveFormatting,
	EditorView.contentAttributes.of({ "aria-label": ui.canvas.body }),
];
/** The bars that stay at the top would cover the line that a person types in. */
const belowBars = EditorView.scrollMargins.of(() => ({ top: 128, bottom: 48 }));
/** Tells the editor to draw a light cursor and selection. The colours of the text are the page's own. */
const darkTheme = EditorView.theme({}, { dark: true });

const tools = [
	{ label: ui.canvas.heading, Icon: TextHTwo, start: "## " },
	{ label: ui.canvas.bold, Icon: TextB, start: "**", end: "**" },
	{ label: ui.canvas.italic, Icon: TextItalic, start: "*", end: "*" },
	{ label: ui.canvas.link, Icon: LinkSimple, start: "[", end: "](https://)" },
	{ label: ui.canvas.list, Icon: ListBullets, start: "- " },
	{ label: ui.canvas.quote, Icon: Quotes, start: "> " },
	{ label: ui.canvas.code, Icon: Code, start: "`", end: "`" },
];

export interface CanvasHandle {
	/** Where the cursor is, or the end of the text if nobody has placed it yet. */
	cursor(): number;
}

/** A place in another document that holds the text instead of the canvas. */
export interface CanvasSlot {
	element: HTMLElement;
	/** Where the cursor starts. */
	cursor: number;
	extensions: Extension;
}

interface Props {
	ref?: Ref<CanvasHandle>;
	/** Null while no text is open in the other document. Absent for a canvas that shows its own text. */
	slot?: CanvasSlot | null;
	/** More controls after the formatting. */
	tools?: ReactNode;
	body: string;
	/** The names of the files that the page can use. */
	files: string[];
	busy: boolean;
	mediaOpen: boolean;
	/** Open or close the media panel. Without it, the page cannot hold files. */
	onMedia?(): void;
	/** Attach a file and return its name, or nothing if the person cancels. */
	onUpload(file: File): Promise<string | undefined>;
	onChange(text: string): void;
	/** The media panel, between the tools and the text. */
	children?: ReactNode;
}

export function WritingCanvas({
	ref,
	slot,
	tools: moreTools,
	body,
	files,
	busy,
	mediaOpen,
	onMedia,
	onUpload,
	onChange,
	children,
}: Props) {
	const dark = useDark();
	const idle = busy || slot === null;
	const slotExtensions = slot?.extensions;
	const editor = useRef<ReactCodeMirrorRef>(null);
	const placed = useRef(false);
	const [tagAtCursor, setTagAtCursor] = useState<PlacedShortcodeTag>();
	const [dialog, setDialog] = useState<{
		tag?: PlacedShortcodeTag;
		model?: ShortcodeModel;
		selected: string;
	}>();
	const shortcodes = useQuery(shortcodesQuery).data ?? [];

	const slashActions = useRef<SlashActions>(null!);
	useEffect(() => {
		slashActions.current = { shortcodes, onMedia, onShortcode: insertShortcode };
	});
	const canvasExtensions = useMemo(
		() => [
			// The slot goes first, since its keys come before those of the slash menu. It keeps the colours of the site.
			slotExtensions ?? [belowBars, ...(dark ? [darkTheme] : [])],
			...extensions,
			slashMenu(() => slashActions.current),
		],
		[dark, slotExtensions],
	);

	/** Start where the person clicked. The slot is in its page only after this render. */
	function openSlot(view: EditorView) {
		if (!slot) return;
		requestAnimationFrame(() => {
			view.dispatch({ selection: { anchor: Math.min(slot.cursor, view.state.doc.length) }, scrollIntoView: true });
			view.focus();
		});
	}

	function selection() {
		const view = editor.current?.view;
		if (!view) return { from: body.length, to: body.length };
		return placed.current ? view.state.selection.main : { from: view.state.doc.length, to: view.state.doc.length };
	}

	useImperativeHandle(ref, () => ({ cursor: () => selection().to }));

	function trackCursor({ state, docChanged, selectionSet }: ViewUpdate) {
		if (!docChanged && !selectionSet) return;
		if (selectionSet) placed.current = true;
		const { head } = state.selection.main;
		const tags = shortcodeTags(state.doc.toString());
		setTagAtCursor(tags.find(({ closing, start, end }) => !closing && start <= head && head <= end));
	}

	function format(start: string, end?: string) {
		const view = editor.current?.view;
		if (!view || busy) return;
		const { main } = view.state.selection;
		const selected = view.state.sliceDoc(main.from, main.to);
		// Markdown ignores marks that touch a space, so they go around the words alone.
		const from = main.from + (selected.trim() ? selected.length - selected.trimStart().length : 0);
		const to = from + selected.trim().length;
		const anchor = end ? from : view.state.doc.lineAt(from).from;
		const selection = view.state.sliceDoc(anchor, to);

		view.dispatch({
			changes: { from: anchor, to, insert: start + selection + (end ?? "") },
			selection: { anchor: from + start.length, head: to + start.length },
		});
		view.focus();
	}

	function openInsert() {
		const { from, to } = selection();
		setDialog({ selected: editor.current?.view?.state.sliceDoc(from, to) ?? "" });
	}

	/** Insert a shortcode at the cursor, and ask first if it takes any values. */
	function insertShortcode(model: ShortcodeModel) {
		if (model.params.length || model.wraps) setDialog({ model, selected: "" });
		else writeTag({ name: model.name, percent: model.percent, params: [] }, model);
	}

	function writeTag(tag: ShortcodeTag, model?: ShortcodeModel, inner?: string) {
		const view = editor.current?.view;
		if (!view) return;

		const text = writeShortcode(tag, inner, model?.inline ? "" : "\n");
		const { from, to } = selection();
		// A shortcode that wraps text takes the place of the selection. Others go after it.
		const start = inner === undefined ? to : from;
		const changes = dialog?.tag
			? { from: dialog.tag.start, to: dialog.tag.end, insert: text }
			: model?.inline
				? { from: start, to, insert: text }
				: placeBlock(view.state.doc.toString(), start, to, text);

		view.dispatch({
			changes,
			selection: { anchor: changes.from + changes.insert.trimEnd().length },
			scrollIntoView: true,
		});
	}

	const text = (
		<CodeMirror
			ref={editor}
			root={slot?.element.ownerDocument}
			theme="none"
			extensions={canvasExtensions}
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
			onCreateEditor={openSlot}
			onUpdate={trackCursor}
			minHeight={slot ? undefined : "48dvh"}
			placeholder={ui.canvas.placeholder}
		/>
	);

	return (
		<section className={styles.canvas}>
			<div
				className={styles.tools}
				data-one-line={slot !== undefined || undefined}
				role="group"
				aria-label={ui.canvas.formatting}
			>
				{tools.map(({ label, Icon, start, end }) => (
					<button
						key={label}
						className={styles.tool}
						aria-label={label}
						title={label}
						disabled={idle}
						onMouseDown={(event) => event.preventDefault()}
						onClick={() => format(start, end)}
					>
						<Icon size={19} />
					</button>
				))}
				{onMedia && (
					<Button className={styles.insert} disabled={busy} aria-expanded={mediaOpen} onClick={onMedia}>
						<Image size={17} />
						{ui.canvas.insertMedia}
					</Button>
				)}
				{shortcodes.length > 0 && (
					<Button className={styles.insert} disabled={idle} onClick={openInsert}>
						<Plus size={17} />
						{ui.canvas.insertBlock}
					</Button>
				)}
				{tagAtCursor && (
					<Button
						className={styles.insert}
						disabled={busy}
						onClick={() => setDialog({ tag: tagAtCursor, selected: "" })}
					>
						<PencilSimple size={17} />
						{ui.canvas.edit(fieldLabel(tagAtCursor.name).toLowerCase())}
					</Button>
				)}
				{moreTools}
			</div>
			{children}
			{slot === undefined && text}
			{slot && createPortal(text, slot.element)}
			{dialog && (
				<ShortcodeDialog
					models={shortcodes}
					tag={dialog.tag}
					model={dialog.model}
					selected={dialog.selected}
					files={files}
					busy={busy}
					onUpload={onUpload}
					onSubmit={writeTag}
					onClose={() => {
						setDialog(undefined);
						editor.current?.view?.focus();
					}}
				/>
			)}
		</section>
	);
}
