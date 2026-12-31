import { isLinkHelper, shortcodeTags, writeShortcode } from "@cms-for-hugo/hugo/shortcode";
import type { Page } from "./client";

/** A Markdown link and its place in the text. */
export interface ContentLink {
	start: number;
	end: number;
	text: string;
	/** What is between the parentheses, without a title. */
	address: string;
	addressStart: number;
	addressEnd: number;
	/** The page that Hugo looks up, with any "#section". Absent for a web address. */
	reference?: string;
}

const address = String.raw`\{\{[<%][^\n]*?[>%]\}\}|<[^<>\n]*>|[^\s()]*(?:\([^\s()]*\)[^\s()]*)*`;
const linkPattern = new RegExp(String.raw`(?<![!\\])\[((?:\\.|[^\[\]\\])+)\]\((${address})(?:[ \t]+"[^"\n]*")?\)`, "g");

function readReference(address: string) {
	const [tag] = shortcodeTags(address);
	if (!tag || !isLinkHelper(tag.name)) return;
	return tag.params.find(({ name }) => name === null || name === "path")?.value;
}

/** Find the links, without the images. */
export function contentLinks(source: string): ContentLink[] {
	return [...source.matchAll(linkPattern)].map(({ 0: whole, 1: text, 2: address, index: start }) => {
		const addressStart = start + text.length + 3;
		return {
			start,
			end: start + whole.length,
			text,
			address,
			addressStart,
			addressEnd: addressStart + address.length,
			reference: readReference(address),
		};
	});
}

/** The path that names a page to Hugo inside its language. */
export function pagePath({ folder, name, list, bundle }: Page) {
	return "/" + (list || bundle ? folder : [folder, name].filter(Boolean).join("/"));
}

/** A link address that Hugo turns into the page's own, and that fails the build if the page goes away. */
export function pageAddress(page: Page) {
	const path = { name: null, value: pagePath(page), quoted: true };
	return writeShortcode({ name: "relref", percent: false, params: [path] });
}

/** The page that a reference names. People also write it with the filename or without the first folders. */
export function referencedPage(reference: string, pages: Page[]) {
	const path = reference
		.replace(/#.*$/, "")
		.replace(/(^|\/)_?index(\.[\w-]+)?\.md$/, "")
		.replace(/\.md$/, "")
		.replace(/^\/|\/$/g, "");
	const exact = pages.find((page) => pagePath(page) === "/" + path);
	if (exact || !path) return exact;

	const partial = pages.filter((page) => pagePath(page).endsWith("/" + path));
	return partial.length === 1 ? partial[0] : undefined;
}

/** Pages that a link can name. Hugo stops the whole build at a link to a page that it leaves out. */
export function linkablePages(pages: Page[], language: string) {
	return pages.filter((page) => page.language === language && page.live && !page.hidden && !page.invalid);
}

/** The address that a person typed or pasted, ready for a link, or nothing if it looks like a search. */
export function webAddress(typed: string) {
	const text = typed.trim();
	if (!text || /\s/.test(text)) return;

	const encoded = text.replaceAll("(", "%28").replaceAll(")", "%29");
	if (/^(https?:\/\/|mailto:|tel:|#)./i.test(text)) return encoded;
	if (/^[^@/]+@[^@/]+\.\p{L}{2,}$/u.test(text)) return "mailto:" + text;
	if (/^[\p{L}\d-]+(\.[\p{L}\d-]+)*\.\p{L}{2,}(:\d+)?([/?#].*)?$/u.test(text)) return "https://" + encoded;
}

export function linkMarkdown(text: string, address: string) {
	return `[${text}](${address})`;
}

export function escapeLinkText(text: string) {
	return text.replace(/[[\]\\]/g, "\\$&");
}
