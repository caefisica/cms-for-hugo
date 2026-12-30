import { metadata } from "./metadata.js";
import { locatePage, type ContentLanguage } from "./languages.js";

const MAX_HTML = 6 * 1024 * 1024;

export interface LivePage {
	html: string;
	/** Where the site shows the page, for its links and images. */
	base: string;
}

/** Hugo makes a slug this way with its standard settings. */
function slug(title: string) {
	return title
		.toLowerCase()
		.replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, "")
		.trim()
		.replace(/[\s-]+/g, "-");
}

/** Where a page can be when the CMS has not been deployed since it was added. */
function likelyAddresses(path: string, source: string, languages: ContentLanguage[]) {
	const { language, folder, name, bundle } = locatePage(path, languages);
	const prefix = language && language !== languages[0]?.code ? [language] : [];
	const parts = [...prefix, ...folder.split("/"), ...(bundle ? [] : [name])].filter(Boolean);
	const byFolder = parts.join("/").toLowerCase().replace(/\s+/g, "-");

	const { title } = metadata(source);
	const titleSlug = title ? slug(String(title)) : "";
	if (!titleSlug || name === "_index") return [byFolder];

	const parent = byFolder.split("/").slice(0, -1);
	const plain = titleSlug.normalize("NFD").replace(/\p{M}/gu, "");
	return [byFolder, ...[titleSlug, plain].map((last) => [...parent, last].join("/"))];
}

/** Read a page from the site that visitors see. Returns null if no likely address has it. */
export async function readLivePage(
	siteUrl: string,
	page: { path: string; source: string },
	addresses: Record<string, string>,
	languages: ContentLanguage[],
): Promise<LivePage | null> {
	const site = new URL(siteUrl.replace(/\/*$/, "/"));
	const known = addresses[page.path];
	const likely = likelyAddresses(page.path, page.source, languages).map((address) => (address ? address + "/" : ""));

	for (const address of new Set([...(known === undefined ? [] : [known]), ...likely])) {
		// The "./" keeps an address inside the site whatever its text is.
		const url = new URL("./" + address.replace(/^\/+/, ""), site);
		const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
		const isPage = response.ok && response.headers.get("Content-Type")?.startsWith("text/html");
		const inSite = !response.url || new URL(response.url).origin === site.origin;
		if (!isPage || !inSite) {
			await response.body?.cancel();
			continue;
		}

		const html = await response.text();
		if (html.length <= MAX_HTML) return { html, base: response.url || url.href };
	}
	return null;
}
