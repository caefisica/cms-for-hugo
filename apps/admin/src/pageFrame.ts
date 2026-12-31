import { isLinkHelper, shortcodeTags } from "@cms-for-hugo/hugo/shortcode";
import { micromark } from "micromark";
import { gfm, gfmHtml } from "micromark-extension-gfm";
import type { Resource } from "./client";
import { fieldLabel } from "./fieldNames";
import { ui } from "./interfaceText";
import { lettersOf, readableParts, splitBlocks, withoutAttributes } from "./pageBlocks";
import formattingStyles from "./liveFormatting.module.css?inline";
import frameStyles from "./pageFrame.css?inline";
import { BODY, BODY_END, BODY_START, type SitePage } from "./sitePage";
import menuStyles from "./slashMenu.module.css?inline";
import canvasStyles from "./WritingCanvas.module.css?inline";

const SLOT = "data-cms-slot";

/** A part of the body that is shown and edited as one, and its place in the body. */
export interface Piece {
	start: number;
	end: number;
	text: string;
}

/** The part of the body that is being edited, which is all that is not before or after it. */
export interface Active {
	id: number;
	before: string;
	after: string;
	/** Where the cursor starts. */
	cursor: number;
	/** The element in the page that holds the editor. */
	slot: HTMLElement;
}

export function activeText(body: string, { before, after }: Active) {
	const fits = body.length >= before.length + after.length && body.startsWith(before) && body.endsWith(after);
	return fits ? body.slice(before.length, body.length - after.length) : null;
}

/** Divide the body into pieces. Blocks that share one piece of the site's HTML stay together. */
export function pagePieces(body: string, site: SitePage): Piece[] {
	const blocks = splitBlocks(body);
	const groups = site.blocks.filter(({ source }) => splitBlocks(source).length > 1);
	const pieces: Piece[] = [];

	for (let index = 0; index < blocks.length; index++) {
		const { start } = blocks[index];
		const group = groups.find(({ source }) => body.startsWith(source, start));
		const last = group ? blocks.findIndex(({ end }) => end === start + group.source.length) : -1;
		if (last > index) index = last;
		const { end } = blocks[index];
		pieces.push({ start, end, text: body.slice(start, end) });
	}
	return pieces;
}

/** The page in its own document, with the policy that keeps the site's code from running beside the CMS. */
export function frameDocument(site: SitePage, base: string | null) {
	const page = new DOMParser().parseFromString(site.html, "text/html");
	const policy = page.createElement("meta");
	policy.httpEquiv = "Content-Security-Policy";
	policy.content = "script-src 'none'; object-src 'none'; form-action 'none'";
	const address = page.createElement("base");
	if (base) address.href = base;
	const style = page.createElement("style");
	style.textContent = canvasStyles + formattingStyles + menuStyles + frameStyles;

	page.head.prepend(policy, ...(base ? [address] : []));
	page.head.append(style);
	return "<!doctype html>\n" + page.documentElement.outerHTML;
}

function escapeHtml(text: string) {
	return text.replace(/[&<>"]/g, (character) => `&#${character.charCodeAt(0)};`);
}

/** Show Markdown that the site has not built yet. Only Hugo can run a shortcode, so its name stands for it. */
function draftHtml(text: string, definitions: string) {
	let html = "";
	let end = 0;
	for (const tag of shortcodeTags(text)) {
		const chip = `<span data-cms-shortcode="">${escapeHtml(fieldLabel(tag.name))}</span>`;
		// A link needs some address to look like one.
		const shown = isLinkHelper(tag.name) ? "#" : chip;
		html += text.slice(end, tag.start) + (tag.closing ? "" : shown);
		end = tag.end;
	}
	html += withoutAttributes(text.slice(end));

	return micromark(html + "\n\n" + definitions, {
		allowDangerousHtml: true,
		extensions: [gfm()],
		htmlExtensions: [gfmHtml()],
	});
}

/** The element that gives the editor the look of what it edits. */
export function createSlot(doc: Document, text: string) {
	const level = /^(#{1,6}) /.exec(text)?.[1].length;
	const slot = doc.createElement(level ? "h" + level : "p");
	slot.setAttribute(SLOT, "");

	// The slash menu opens inside the slot and needs the colours of the CMS, not those of the site.
	const admin = getComputedStyle(document.documentElement);
	for (const name of [
		"--float",
		"--ink",
		"--muted",
		"--tint",
		"--active",
		"--accent",
		"--line",
		"--shadow",
		"--control",
	])
		slot.style.setProperty(name, admin.getPropertyValue(name));
	return slot;
}

export type PageFrame = ReturnType<typeof pageFrame>;

/** Shows the pieces of a body inside the site's page. */
export function pageFrame(doc: Document, site: SitePage) {
	const container = doc.querySelector(`[${BODY}]`)!;
	const known = new Map(site.blocks.map(({ source, html }) => [source, html]));
	let shown: { piece: Piece; nodes: ChildNode[] }[] = [];

	// Comments mark the place without counting as children in the theme's selectors.
	const marks = [BODY_START, BODY_END].map((name) => {
		const mark = doc.createComment(name);
		container.querySelector(`[${name}]`)!.replaceWith(mark);
		return mark;
	});

	function render(text: string, definitions: string, files: Resource[]) {
		const template = doc.createElement("template");
		template.innerHTML = known.get(text) ?? draftHtml(text, definitions);
		for (const image of template.content.querySelectorAll("img")) {
			const name = decodeURIComponent((image.getAttribute("src") ?? "").replace(/%(?![\da-f]{2})/gi, "%25"));
			const file = files.find(({ filename }) => filename === name);
			if (!file) continue;
			image.src = location.origin + "/admin/api/resources/" + file.id;
			image.removeAttribute("srcset");
		}
		return [...template.content.childNodes].filter(
			(node) => node.nodeType === Node.ELEMENT_NODE || node.textContent!.trim(),
		);
	}

	function show(pieces: Piece[], files: Resource[], body: string, active: { slot: HTMLElement; index: number } | null) {
		const definitions = (body.match(/^\[[^\]^]+\]:.*$/gm) ?? []).join("\n");
		const before = Map.groupBy(shown, ({ piece }) => piece.text);
		shown = pieces.map((piece) => {
			const same = before.get(piece.text)?.shift();
			return { piece, nodes: same?.nodes ?? render(piece.text, definitions, files) };
		});

		const nodes: ChildNode[] = shown.flatMap(({ nodes }) => nodes);
		if (active) {
			const earlier = shown.slice(0, active.index).reduce((count, item) => count + item.nodes.length, 0);
			nodes.splice(earlier, 0, active.slot);
		} else if (!nodes.length) {
			const empty = doc.createElement("p");
			empty.setAttribute("data-cms-empty", "");
			empty.textContent = ui.pageView.empty;
			nodes.push(empty);
		}

		const wanted = new Set<Node>(nodes);
		for (let node = marks[0].nextSibling; node && node !== marks[1];) {
			const next: ChildNode | null = node.nextSibling;
			if (!wanted.has(node)) node.remove();
			node = next;
		}
		// A node that is in place does not move, since a move would take the cursor out of the editor.
		let place = marks[0].nextSibling;
		for (const node of nodes) {
			if (node === place) place = place.nextSibling;
			else container.insertBefore(node, place);
		}
	}

	/** The piece at a point of the page, and the place in its text. */
	function pieceAt(target: Node, x: number, y: number) {
		let node: Node | null = target;
		while (node && node.parentNode !== container) node = node.parentNode;
		const found = shown.find(({ nodes }) => nodes.includes(node as ChildNode));
		if (!found) return null;

		const range = doc.createRange();
		range.setStartBefore(found.nodes[0]);
		const caret = doc.caretPositionFromPoint?.(x, y);
		if (!caret || !container.contains(caret.offsetNode)) return { piece: found.piece, cursor: found.piece.text.length };
		range.setEnd(caret.offsetNode, caret.offset);
		return { piece: found.piece, cursor: placeOfLetter(found.piece.text, lettersOf(range.toString()).length) };
	}

	return {
		container,
		show,
		pieceAt,
		pieces: () => shown.map(({ piece }) => piece),
	};
}

/** Where the Markdown is after as many letters as the page shows before a point. */
export function placeOfLetter(text: string, count: number) {
	const parts = readableParts(text);
	if (!parts.length) return text.length;
	if (!count) return parts[0].from;

	let left = count;
	for (const { from, to } of parts) {
		for (let offset = from; offset < to; offset++) {
			if (lettersOf(text[offset]) && --left === 0) return offset + 1;
		}
	}
	return parts[parts.length - 1].to;
}
