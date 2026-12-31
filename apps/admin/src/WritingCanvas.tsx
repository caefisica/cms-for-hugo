import { useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import { useQuery } from "@tanstack/react-query";
import CodeMirror, { type ReactCodeMirrorRef, type ViewUpdate } from "@uiw/react-codemirror";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorView, keymap } from "@codemirror/view";
import { Prec, type Extension } from "@codemirror/state";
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
	isLinkHelper,
	shortcodeTags,
	writeShortcode,
	type PlacedShortcodeTag,
	type ShortcodeTag,
} from "@cms-for-hugo/hugo/shortcode";
import { Button } from "./Button";
import { title, type ShortcodeModel } from "./client";
import {
	contentLinks,
	escapeLinkText,
	linkablePages,
	linkMarkdown,
	referencedPage,
	type ContentLink,
} from "./contentLinks";
import { fieldLabel } from "./fieldNames";
import { LinkDialog } from "./LinkDialog";
import { isCode, liveFormatting } from "./liveFormatting";
import { shortcodesQuery } from "./queries";
import { ShortcodeDialog } from "./ShortcodeDialog";
import { placeBlock } from "./shortcodeForm";
import { useDark } from "./theme";
import { slashMenu, type SlashActions } from "./slashMenu";
import { joinWrappedLines, startParagraph } from "./wrappedLines";
import { useWorkspace } from "./workspaceContext";
import { ui } from "./interfaceText";
import styles from "./WritingCanvas.module.css";

const extensions = [
	// Its own Enter key goes first, since it continues lists and quotes.
	markdown({ base: markdownLanguage }),
	Prec.high(keymap.of([{ key: "Enter", run: startParagraph }])),
	EditorView.lineWrapping,
	joinWrappedLines,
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
	/** Links go to pages in this language. */
	language: string;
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
	language,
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
	const [linkAtCursor, setLinkAtCursor] = useState<ContentLink>();
	/** Open while set. It holds the link to change, if there is one. */
	const [linking, setLinking] = useState<{ link?: ContentLink }>();
	const shortcodes = useQuery(shortcodesQuery).data ?? [];
	const pages = (useWorkspace().library?.pages ?? []).filter((page) => page.language === language);

	function pageName(reference: string) {
		const page = referencedPage(reference, pages);
		return page ? title(page) : reference;
	}

	/** What the editor's extensions call. They outlive a render. */
	const actions = useRef<SlashActions & { pageName: typeof pageName }>(null!);
	useEffect(() => {
		actions.current = { shortcodes, onMedia, onLink: openLink, onShortcode: insertShortcode, pageName };
	});
	const canvasExtensions = useMemo(
		() => [
			// The slot goes first, since its keys come before those of the slash menu. It keeps the colours of the site.
			slotExtensions ?? [belowBars, ...(dark ? [darkTheme] : [])],
			...extensions,
			// The first drawing comes before the effect that fills the actions.
			liveFormatting((reference) => actions.current?.pageName(reference) ?? reference),
			slashMenu(() => actions.current),
			Prec.high(keymap.of([{ key: "Mod-k", run: openLinkFromKeyboard, stopPropagation: true }])),
		],
		[dark, slotExtensions],
	);

	function openLinkFromKeyboard() {
		actions.current.onLink();
		return true;
	}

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
		const { from, to, head } = state.selection.main;
		const source = state.doc.toString();
		const tags = shortcodeTags(source).filter(({ name, closing }) => !closing && !isLinkHelper(name));
		setTagAtCursor(tags.find(({ start, end }) => start <= head && head <= end));
		setLinkAtCursor(contentLinks(source).find(({ start, end }) => start <= from && to <= end && !isCode(state, start)));
	}

	function openLink() {
		if (!busy) setLinking({ link: linkAtCursor });
	}

	/** Change where the link goes, or put a link around the selected words. */
	function writeLink(address: string, name: string) {
		const view = editor.current?.view;
		if (!view) return;

		if (linking?.link) {
			const { addressStart, addressEnd } = linking.link;
			view.dispatch({ changes: { from: addressStart, to: addressEnd, insert: address } });
			return;
		}
		const chosen = selection();
		const selected = view.state.sliceDoc(chosen.from, chosen.to);
		const text = selected.trim();
		// Markdown keeps the spaces around the words out of the link.
		const from = chosen.from + (text ? selected.length - selected.trimStart().length : 0);
		const insert = linkMarkdown(text || escapeLinkText(name), address);
		view.dispatch({
			changes: { from, to: text ? from + text.length : chosen.to, insert },
			selection: { anchor: from + insert.length },
			scrollIntoView: true,
		});
	}

	function removeLink() {
		if (!linking?.link) return;
		const { start, end, text } = linking.link;
		editor.current?.view?.dispatch({ changes: { from: start, to: end, insert: text } });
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
				<button
					className={styles.tool}
					aria-label={ui.canvas.link}
					aria-pressed={linkAtCursor !== undefined}
					title={linkAtCursor ? ui.link.change : ui.canvas.link}
					disabled={idle}
					onMouseDown={(event) => event.preventDefault()}
					onClick={openLink}
				>
					<LinkSimple size={19} />
				</button>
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
			{linking && (
				<LinkDialog
					pages={linkablePages(pages, language)}
					current={linking.link && (linking.link.reference ? pageName(linking.link.reference) : linking.link.address)}
					onChoose={writeLink}
					onRemove={removeLink}
					onClose={() => {
						setLinking(undefined);
						editor.current?.view?.focus();
					}}
				/>
			)}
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
