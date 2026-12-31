import { completionStatus } from "@codemirror/autocomplete";
import { EditorView, keymap } from "@codemirror/view";
import { Prec } from "@codemirror/state";
import { ArrowDown, ArrowUp, Copy, Plus, RowsPlusBottom, Trash } from "@phosphor-icons/react";
import {
	useEffect,
	useImperativeHandle,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
	type ReactNode,
	type Ref,
} from "react";
import { flushSync } from "react-dom";
import { Button } from "./Button";
import type { Resource } from "./client";
import { fieldLabel } from "./fieldNames";
import { ui } from "./interfaceText";
import {
	activeText,
	createSlot,
	frameDocument,
	pageFrame,
	pagePieces,
	type Active,
	type PageFrame,
	type Piece,
} from "./pageFrame";
import { FIELD } from "./sitePage";
import type { SiteView } from "./sitePageQuery";
import { WritingCanvas, type CanvasHandle } from "./WritingCanvas";
import styles from "./PageView.module.css";

interface Props {
	ref?: Ref<CanvasHandle>;
	view: SiteView;
	language: string;
	body: string;
	/** The page's text fields by name. */
	fields: Map<string, string>;
	resources: Resource[];
	files: string[];
	busy: boolean;
	mediaOpen: boolean;
	onMedia?(): void;
	onUpload(file: File): Promise<string | undefined>;
	onChange(body: string): void;
	onField(name: string, value: string): void;
	children?: ReactNode;
}

/** A tag, a shortcode, a formula or a code block ends here, so text cannot go on after it. */
const ENDS_CLOSED = /(?:>|\}\}|\$\$|```|~~~)\s*$/;

/** Join two parts of a body with one blank line. */
function join(before: string, after: string) {
	const [start, end] = [before.trimEnd(), after.trimStart()];
	return start && end ? start + "\n\n" + end : start + end;
}

/** The site's own page, where a click on a text opens the editor in its place. */
export function PageView({
	ref,
	view,
	body: source,
	fields,
	resources,
	onChange,
	onField,
	busy,
	children,
	...canvasProps
}: Props) {
	const body = source.replaceAll("\r\n", "\n");
	const iframe = useRef<HTMLIFrameElement>(null);
	const canvas = useRef<CanvasHandle>(null);
	const [frame, setFrame] = useState<PageFrame>();
	const [chosen, setActive] = useState<Active | null>(null);
	const [removed, setRemoved] = useState<{ before: string; after: string }>();
	const html = useMemo(() => frameDocument(view.site, view.base), [view]);

	// A change from elsewhere, such as an older version, can leave nothing of the text that was open.
	const text = chosen && activeText(body, chosen);
	const active = text === null ? null : chosen;

	const before = useMemo(() => pagePieces(active?.before ?? body, view.site), [active?.before ?? body, view]);
	const after = useMemo(() => pagePieces(active?.after ?? "", view.site), [active?.after, view]);

	useImperativeHandle(ref, () => ({
		cursor: () => (active ? active.before.length + (canvas.current?.cursor() ?? 0) : body.length),
	}));

	useLayoutEffect(() => {
		const place = active && { slot: active.slot, index: before.length };
		frame?.show([...before, ...after], resources, body, place);
	}, [frame, active, before, after, resources]);

	useEffect(() => {
		if (!frame) return;
		const doc = frame.container.ownerDocument;
		for (const element of doc.querySelectorAll<HTMLElement>(`[${FIELD}]`)) {
			const value = fields.get(element.getAttribute(FIELD)!) ?? "";
			if (element !== doc.activeElement && element.textContent !== value) element.textContent = value;
			element.contentEditable = busy ? "false" : "plaintext-only";
		}
	}, [frame, fields, busy]);

	function open(start: number, end: number, cursor: number, base = body) {
		if (!frame) return;
		const slot = createSlot(frame.container.ownerDocument, base.slice(start, end));
		setActive({ id: Date.now(), before: base.slice(0, start), after: base.slice(end), cursor, slot });
	}

	/** Close the open text, and drop the blank lines that it leaves. Returns the body that stays. */
	function close() {
		setActive(null);
		if (!active || text === null) return body;
		const tidy = text.trim()
			? active.before + text.replace(/^\n+|\s+$/g, "") + active.after
			: join(active.before, active.after);
		if (tidy !== body) onChange(tidy);
		return tidy;
	}

	/** Open a piece after closing another, which can move it. */
	function openPiece(piece: Piece, cursor: number) {
		const tidy = close();
		const isLater = active && piece.start >= active.before.length;
		const start = isLater ? piece.start + tidy.length - body.length : piece.start;
		open(start, start + piece.text.length, cursor, tidy);
	}

	/** The pieces around the open text, by their place in the whole body. */
	function neighbours() {
		const offset = active!.before.length + text!.length;
		const next = after[0] && { ...after[0], start: after[0].start + offset, end: after[0].end + offset };
		return { previous: before[before.length - 1] as Piece | undefined, next: next as Piece | undefined };
	}

	function addText(at: "end" | "below") {
		const tidy = close();
		const position = at === "below" && active ? tidy.length - active.after.length : tidy.trimEnd().length;
		const [start, end] = [tidy.slice(0, position).trimEnd(), tidy.slice(position).trimStart()];
		const [gapBefore, gapAfter] = [start && "\n\n", end && "\n\n"];
		const next = start + gapBefore + gapAfter + end;
		if (next !== tidy) onChange(next);
		open(start.length + gapBefore.length, start.length + gapBefore.length, 0, next);
	}

	function move(direction: "up" | "down") {
		const { previous, next } = neighbours();
		const other = direction === "up" ? previous : next;
		if (!other || !active || text === null) return;

		const own = { start: active.before.length, end: active.before.length + text.length };
		const [first, second] = direction === "up" ? [other, own] : [own, other];
		const gap = body.slice(first.end, second.start);
		const moved = body.slice(second.start, second.end) + gap + body.slice(first.start, first.end);
		const start = direction === "up" ? first.start : first.start + (second.end - second.start) + gap.length;

		onChange(body.slice(0, first.start) + moved + body.slice(second.end));
		setActive({
			...active,
			before:
				direction === "up"
					? body.slice(0, first.start)
					: body.slice(0, first.start) + moved.slice(0, start - first.start),
			after: direction === "up" ? moved.slice(text.length) + body.slice(second.end) : body.slice(second.end),
		});
	}

	function duplicate() {
		if (!active || text === null) return;
		onChange(active.before + text + "\n\n" + text + active.after);
		setActive({ ...active, before: active.before + text + "\n\n" });
	}

	function remove() {
		if (!active) return;
		const rest = join(active.before, active.after);
		setRemoved({ before: body, after: rest });
		setActive(null);
		onChange(rest);
	}

	/** Backspace at the start joins the text to the one before it, as in any editor. */
	function joinPrevious() {
		const { previous } = neighbours();
		if (!previous || !active || text === null) return false;
		if (ENDS_CLOSED.test(previous.text)) return leaveTo("previous");
		const joined = body.slice(0, previous.end) + text + active.after;
		onChange(joined);
		open(previous.start, previous.end + text.length, previous.text.length, joined);
		return true;
	}

	function leaveTo(direction: "previous" | "next") {
		const piece = neighbours()[direction];
		if (piece) openPiece(piece, direction === "previous" ? piece.text.length : 0);
		return Boolean(piece);
	}

	/** The way in from the keyboard. The arrows go on to the other pieces. */
	function enterText() {
		const first = frame?.pieces()[0];
		if (first) openPiece(first, 0);
		else addText("end");
	}

	const actions = useRef({ addText, click, close, enterText, joinPrevious, leaveTo, onField });
	useLayoutEffect(() => {
		actions.current = { addText, click, close, enterText, joinPrevious, leaveTo, onField };
	});

	function click(event: MouseEvent) {
		const target = event.target as Node;
		const element = target.nodeType === Node.ELEMENT_NODE ? (target as Element) : target.parentElement;
		if (!frame || active?.slot.contains(target)) return;
		event.preventDefault();
		if (element?.closest(`[${FIELD}]`)) return void close();

		const selection = frame.container.ownerDocument.getSelection();
		if (selection && !selection.isCollapsed) return;
		if (element?.closest("[data-cms-empty]")) return addText("end");

		const found = frame.pieceAt(target, event.clientX, event.clientY);
		if (!found) return void close();
		const isAfter = active && after.length && frame.pieces().indexOf(found.piece) >= before.length;
		const offset = isAfter ? active.before.length + text!.length : 0;
		openPiece({ ...found.piece, start: found.piece.start + offset, end: found.piece.end + offset }, found.cursor);
	}

	function connect() {
		const doc = iframe.current!.contentDocument!;
		setActive(null);
		const shownPage = pageFrame(doc, view.site);
		shownPage.container.setAttribute("tabindex", "0");
		shownPage.container.setAttribute("aria-label", ui.canvas.body);
		setFrame(shownPage);

		for (const element of doc.querySelectorAll(`[${FIELD}]`)) {
			element.setAttribute("role", "textbox");
			element.setAttribute("aria-label", fieldLabel(element.getAttribute(FIELD)!));
		}

		doc.addEventListener("click", (event) => actions.current.click(event), true);
		doc.addEventListener("submit", (event) => event.preventDefault());

		doc.addEventListener("input", (event) => {
			const element = event.target as HTMLElement;
			const name = element.getAttribute(FIELD);
			if (!name) return;
			// A save can come before React draws this letter, and it must not send the older text.
			flushSync(() => actions.current.onField(name, element.textContent!.replace(/\s*\n\s*/g, " ")));
		});

		doc.addEventListener("keydown", (event) => {
			const { key, ctrlKey, metaKey } = event;
			const inField = (event.target as Element).hasAttribute(FIELD);
			if (inField && (key === "Enter" || key === "Escape")) {
				event.preventDefault();
				(event.target as HTMLElement).blur();
			}

			if (key === "Enter" && event.target === shownPage.container) {
				event.preventDefault();
				actions.current.enterText();
			}

			// The shortcuts of the CMS work here too, although this is another document.
			if (!(ctrlKey || metaKey) || !["s", "k"].includes(key.toLowerCase())) return;
			event.preventDefault();
			document.body.dispatchEvent(
				new KeyboardEvent("keydown", { key, ctrlKey, metaKey, bubbles: true, cancelable: true }),
			);
		});
	}

	const slotExtensions = useMemo(() => {
		const atEdge = (view: EditorView, forward: boolean) => {
			const { main } = view.state.selection;
			return main.empty && view.moveVertically(main, forward).head === (forward ? view.state.doc.length : 0);
		};
		// The slash menu takes this key while it looks for matches too, but only an open menu needs it.
		const escape = {
			key: "Escape",
			run: ({ state }: EditorView) => {
				if (completionStatus(state) === "active") return false;
				actions.current.close();
				return true;
			},
		};
		const moves = Prec.high(
			keymap.of([
				{
					key: "ArrowUp",
					run: (view) => isEdgeLine(view, false) && atEdge(view, false) && actions.current.leaveTo("previous"),
				},
				{
					key: "ArrowDown",
					run: (view) => isEdgeLine(view, true) && atEdge(view, true) && actions.current.leaveTo("next"),
				},
				{
					// A heading is one line, so what follows it is a text of its own.
					key: "Enter",
					run: ({ state }) => {
						const atEnd = state.selection.main.empty && state.selection.main.head === state.doc.length;
						if (!atEnd || !/^#{1,6} .+$/.test(state.doc.toString())) return false;
						actions.current.addText("below");
						return true;
					},
				},
				{
					key: "Backspace",
					run: ({ state }) =>
						state.selection.main.empty && state.selection.main.head === 0 && actions.current.joinPrevious(),
				},
			]),
		);
		return [Prec.highest(keymap.of([escape])), moves];
	}, []);

	const canUndo = removed && removed.after === body;
	return (
		<section className={styles.view}>
			<div className={styles.controls}>
				<WritingCanvas
					{...canvasProps}
					ref={canvas}
					key={active?.id}
					busy={busy}
					body={text ?? ""}
					slot={active ? { element: active.slot, cursor: active.cursor, extensions: slotExtensions } : null}
					tools={
						active ? (
							<>
								<Button
									icon
									aria-label={ui.pageView.up}
									title={ui.pageView.up}
									disabled={busy || !before.length}
									onClick={() => move("up")}
								>
									<ArrowUp size={17} />
								</Button>
								<Button
									icon
									aria-label={ui.pageView.down}
									title={ui.pageView.down}
									disabled={busy || !after.length}
									onClick={() => move("down")}
								>
									<ArrowDown size={17} />
								</Button>
								<Button
									icon
									aria-label={ui.pageView.duplicate}
									title={ui.pageView.duplicate}
									disabled={busy}
									onClick={duplicate}
								>
									<Copy size={17} />
								</Button>
								<Button
									icon
									aria-label={ui.pageView.remove}
									title={ui.pageView.remove}
									disabled={busy}
									onClick={remove}
								>
									<Trash size={17} />
								</Button>
								<Button
									icon
									aria-label={ui.pageView.addBelow}
									title={ui.pageView.addBelow}
									disabled={busy}
									onClick={() => addText("below")}
								>
									<RowsPlusBottom size={17} />
								</Button>
							</>
						) : (
							<>
								<Button disabled={busy} onClick={() => addText("end")}>
									<Plus size={17} />
									{ui.pageView.add}
								</Button>
								{canUndo && <Button onClick={() => onChange(removed.before)}>{ui.pageView.undo}</Button>}
							</>
						)
					}
					// The next key can come before React draws this one, and closing must not see the older text.
					onChange={(next) => active && flushSync(() => onChange(active.before + next + active.after))}
				>
					{children}
				</WritingCanvas>
				{!view.own && <p className={styles.note}>{ui.pageView.borrowed}</p>}
			</div>
			<iframe
				ref={iframe}
				className={styles.frame}
				title={ui.pageView.frame}
				// The policy inside the page stops its scripts. Safari needs this permission to send clicks to the CMS.
				sandbox="allow-same-origin allow-scripts"
				srcDoc={html}
				onLoad={connect}
			/>
		</section>
	);
}

/** Whether the cursor is on the first or the last line that a person sees, since a paragraph wraps. */
function isEdgeLine(view: EditorView, last: boolean) {
	const cursor = view.coordsAtPos(view.state.selection.main.head);
	const edge = view.coordsAtPos(last ? view.state.doc.length : 0);
	return Boolean(cursor && edge && Math.abs(cursor.top - edge.top) < 4);
}
