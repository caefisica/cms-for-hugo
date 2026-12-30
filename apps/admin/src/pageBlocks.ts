import { shortcodeTags } from "@cms-for-hugo/hugo/shortcode";
import { fromMarkdown } from "mdast-util-from-markdown";

type MarkdownNode = ReturnType<typeof fromMarkdown>["children"][number];

/** A piece of a page's Markdown that a person edits as one. */
export interface Block {
	start: number;
	end: number;
	text: string;
	/** The letters that visitors read. Null where only Hugo knows them, as in a shortcode or a formula. */
	letters: string | null;
}

interface Span {
	from: number;
	to: number;
}

/** What a horizontal line has instead of letters. */
export const RULE = "<hr>";

const FORMULA = /\$\$[^]*?\$\$|\\\[[^]*?\\\]|\\begin\{([^}]*)\}[^]*?\\end\{\1\}/g;
const INLINE_FORMULA = /\\\(|\$[^\s$][^$]*\$/;
const FOOTNOTE = /\[\^[^\]]+\]/;
const CONTAINER_TAG = /<(\/?)(div|section|figure|table|details|blockquote|aside|ul|ol|dl)\b[^>]*>/gi;
/** Goldmark reads "{.class #id}" after a block or a heading as attributes. */
const ATTRIBUTES = /[ \t\n]*\{[.#][^{}\n]*\}[ \t]*$/;

export function withoutAttributes(text: string) {
	return text.replace(ATTRIBUTES, "");
}

/** Themes and Hugo change spaces, quotes and dashes, so texts are compared by letters and digits alone. */
export function lettersOf(text: string) {
	return text.normalize("NFKC").replace(/[^\p{L}\p{N}]/gu, "");
}

/** The parts of the source that visitors read as text, with their place. */
export function readableParts(source: string) {
	const parts: (Span & { value: string })[] = [];
	(function visit(node: MarkdownNode | ReturnType<typeof fromMarkdown>) {
		if ("children" in node) node.children.forEach(visit);
		else if (node.type === "text" || node.type === "inlineCode" || node.type === "code") {
			parts.push({ from: node.position!.start.offset!, to: node.position!.end.offset!, value: node.value });
		}
	})(fromMarkdown(source));
	return parts;
}

/** Pair each closing tag with the closest opening tag of the same name. */
function pairs(tags: (Span & { name: string; closing: boolean })[]) {
	const open: typeof tags = [];
	const spans: Span[] = [];
	for (const tag of tags) {
		if (!tag.closing) {
			open.push(tag);
			continue;
		}
		const index = open.findLastIndex(({ name }) => name === tag.name);
		if (index < 0) continue;
		spans.push({ from: open[index].from, to: tag.to });
		open.length = index;
	}
	return spans;
}

/** What Hugo reads as one piece even if a blank line divides it. */
function wholeSpans(body: string, code: Span[]) {
	const outsideCode = ({ from }: Span) => !code.some((span) => span.from <= from && from < span.to);

	const shortcodes = shortcodeTags(body).map(({ start, end, ...tag }) => ({ ...tag, from: start, to: end }));
	const html = [...body.matchAll(CONTAINER_TAG)].map((match) => ({
		name: match[2].toLowerCase(),
		closing: match[1] === "/",
		from: match.index,
		to: match.index + match[0].length,
	}));
	const formulas = [...body.matchAll(FORMULA)].map(({ index, 0: text }) => ({ from: index, to: index + text.length }));

	return [...pairs(shortcodes), ...pairs(html.filter(outsideCode)), ...formulas.filter(outsideCode)];
}

function visibleLetters(text: string, nodes: MarkdownNode[]) {
	if (nodes.length > 1) return null;
	const [{ type }] = nodes;
	if (type === "thematicBreak") return RULE;
	if (type === "html" || type === "definition") return null;
	if (type !== "code") {
		if (shortcodeTags(text).length || FOOTNOTE.test(text)) return null;
		if (INLINE_FORMULA.test(text) || text.search(FORMULA) >= 0) return null;
	}

	const values = readableParts(withoutAttributes(text)).map(({ value }) => value);
	return lettersOf(values.join("")) || null;
}

/** Split a page's Markdown into its blocks. Blank lines between them belong to none. */
export function splitBlocks(body: string): Block[] {
	const nodes = fromMarkdown(body).children;
	const place = ({ position }: MarkdownNode) => ({ from: position!.start.offset!, to: position!.end.offset! });
	const spans = wholeSpans(body, nodes.filter(({ type }) => type === "code").map(place));

	const groups: (Span & { nodes: MarkdownNode[] })[] = [];
	for (const node of nodes) {
		const { from, to } = place(node);
		const last = groups.at(-1);
		if (last && spans.some((span) => span.from < last.to && span.to > from)) {
			last.to = to;
			last.nodes.push(node);
		} else groups.push({ from, to, nodes: [node] });
	}

	return groups.map(({ from, to, nodes }) => {
		const text = body.slice(from, to);
		return { start: from, end: to, text, letters: visibleLetters(text, nodes) };
	});
}
