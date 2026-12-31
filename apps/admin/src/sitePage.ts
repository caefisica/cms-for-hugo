import { lettersOf, RULE, splitBlocks, type Block } from "./pageBlocks";

/** The marks that sitePage leaves in the page for the editor to find. */
export const FIELD = "data-cms-field";
export const BODY = "data-cms-body";
export const BODY_START = "data-cms-start";
export const BODY_END = "data-cms-end";

/** The site's page, ready to be edited in a frame. */
export interface SitePage {
	/** The whole page without its scripts and without its body text. */
	html: string;
	/** The body as the site shows it, by the Markdown that Hugo read. */
	blocks: { source: string; html: string }[];
	/** The front matter fields that a person can edit on the page itself. */
	fields: string[];
	/** The field that the page's main heading shows, if it is one of them. */
	heading?: string;
}

/** One block can be a list of one item or a bold line, so its parts have the same letters as the block. */
const INSIDE_BLOCK = "p, ul, ol, dl, blockquote, pre, table, h1, h2, h3, h4, h5, h6";

interface Piece {
	blocks: Block[];
	nodes: ChildNode[];
}

function childLetters(node: ChildNode) {
	return node.nodeName === "HR" ? RULE : lettersOf(node.textContent ?? "");
}

function visibleChildren(parent: Element) {
	return [...parent.childNodes].filter(
		(node) => node.nodeType === Node.ELEMENT_NODE || (node.nodeType === Node.TEXT_NODE && node.textContent!.trim()),
	);
}

/** The element whose children hold the most text of the Markdown. */
function findBody(page: Document, blocks: Block[]) {
	const wanted = new Set(blocks.flatMap(({ letters }) => (letters && letters !== RULE ? [letters] : [])));
	const found = new Map<Element, Set<string>>();

	for (const element of page.body.querySelectorAll("*")) {
		const letters = lettersOf(element.textContent ?? "");
		const parent = element.parentElement;
		if (!wanted.has(letters) || !parent || parent.closest(INSIDE_BLOCK)) continue;
		found.set(parent, (found.get(parent) ?? new Set()).add(letters));
	}

	const size = (texts: Set<string>) => [...texts].join("").length;
	// The body follows a summary with the same text, so the last of equal matches wins.
	const [best] = [...found].reverse().sort(([, a], [, b]) => size(b) - size(a));
	return best?.[0];
}

/** Pair blocks and children in order by the letters they share, for the most pairs. */
function anchors(blocks: Block[], children: string[]) {
	const rows = Array.from({ length: blocks.length + 1 }, () => new Uint16Array(children.length + 1));
	const same = (row: number, column: number) =>
		blocks[row].letters !== null && blocks[row].letters === children[column];
	for (let row = blocks.length - 1; row >= 0; row--) {
		for (let column = children.length - 1; column >= 0; column--) {
			rows[row][column] = same(row, column)
				? rows[row + 1][column + 1] + 1
				: Math.max(rows[row + 1][column], rows[row][column + 1]);
		}
	}

	const found: [number, number][] = [];
	for (let row = 0, column = 0; row < blocks.length && column < children.length;) {
		if (same(row, column)) found.push([row++, column++]);
		else if (rows[row + 1][column] >= rows[row][column + 1]) row++;
		else column++;
	}
	return found;
}

/** Give the children between two sure pairs to the blocks between them. */
function fillGap(blocks: Block[], nodes: ChildNode[]): Piece[] {
	// The site shows an older text of these blocks, so its HTML is of no use for them.
	const outdated = blocks.some(({ letters }) => letters !== null);
	const unknown = blocks.filter(({ letters }) => letters === null);
	if (!unknown.length) return [];
	if (blocks.length === nodes.length) {
		return blocks.flatMap((block, index) =>
			block.letters === null ? [{ blocks: [block], nodes: [nodes[index]] }] : [],
		);
	}
	if (outdated) return [];
	if (!nodes.length) return blocks.map((block) => ({ blocks: [block], nodes: [] }));
	return [{ blocks, nodes }];
}

/** The theme's own title, menu or footer, in the same element as the body. */
function isTheme(node: ChildNode) {
	return node instanceof Element && (node.matches("h1, header, footer, nav") || !!node.querySelector("h1, nav"));
}

function matchBlocks(blocks: Block[], children: ChildNode[]) {
	const pairs = anchors(blocks, children.map(childLetters));
	const [firstPair, lastPair] = [pairs[0], pairs[pairs.length - 1]];
	const first = children.slice(0, firstPair[1]).findLastIndex(isTheme) + 1;
	const footer = children.findIndex((node, index) => index > lastPair[1] && isTheme(node));
	const end = footer < 0 ? children.length : footer;

	const pieces: Piece[] = [];
	let [row, column] = [0, first];
	for (const [nextRow, nextColumn] of [...pairs, [blocks.length, end]]) {
		pieces.push(...fillGap(blocks.slice(row, nextRow), children.slice(column, nextColumn)));
		if (nextRow < blocks.length) pieces.push({ blocks: [blocks[nextRow]], nodes: [children[nextColumn]] });
		[row, column] = [nextRow + 1, nextColumn + 1];
	}
	return { pieces, nodes: children.slice(first, end) };
}

function outerHtml(node: ChildNode) {
	return node instanceof Element ? node.outerHTML : new XMLSerializer().serializeToString(node);
}

/** Where a field can be on the page. A short value such as a name can be in many places, so it must be the heading. */
function fieldPlaces(name: string, letters: string) {
	return name === "title" || letters.length < 20 ? "h1" : "h1, h2, p, div, span";
}

/** Mark the elements that show a field's text and nothing else, so a person can edit them in place. */
function markFields(body: Element, fields: Map<string, string>) {
	const main = body.closest("main, article") ?? body.ownerDocument.body;
	const marked = new Map<string, Element>();
	// The title goes first, since another field can have the same text.
	const names = ["title", ...[...fields.keys()].filter((name) => name !== "title")];

	for (const name of names) {
		const letters = lettersOf(fields.get(name) ?? "");
		if (!letters) continue;
		const shown = [...main.querySelectorAll(fieldPlaces(name, letters))].filter(
			(element) => !element.children.length && lettersOf(element.textContent!) === letters,
		);
		if (shown.length !== 1 || shown[0].hasAttribute(FIELD)) continue;
		shown[0].setAttribute(FIELD, name);
		marked.set(name, shown[0]);
	}
	return marked;
}

function removeActiveParts(page: Document) {
	for (const element of page.querySelectorAll("script, base, meta[http-equiv], link[rel~='preload'], object, embed"))
		element.remove();
}

/**
 * Find where the site shows each block of a page's Markdown.
 * Returns null when the page does not show its body as text, such as a page that only lists others.
 */
export function readSitePage(html: string, body: string, fields: Map<string, string>): SitePage | null {
	const page = new DOMParser().parseFromString(html, "text/html");
	removeActiveParts(page);

	const blocks = splitBlocks(body);
	const container = findBody(page, blocks);
	if (!container) return null;

	const { pieces, nodes } = matchBlocks(blocks, visibleChildren(container));
	const known = pieces.map(({ blocks, nodes }) => ({
		source: body.slice(blocks[0].start, blocks[blocks.length - 1].end),
		html: nodes.map(outerHtml).join("\n"),
	}));

	const [start, end] = [BODY_START, BODY_END].map((name) => {
		const mark = page.createElement("template");
		mark.setAttribute(name, "");
		return mark;
	});
	nodes[0].before(start);
	nodes[nodes.length - 1].after(end);
	for (const node of nodes) node.remove();
	container.setAttribute(BODY, "");
	const marked = markFields(container, fields); // Only the theme is left in the page now.

	return {
		html: "<!doctype html>\n" + page.documentElement.outerHTML,
		blocks: known,
		fields: [...marked.keys()],
		heading: [...marked].find(([, element]) => element.matches("h1"))?.[0],
	};
}
