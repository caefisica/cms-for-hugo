import { bundleFolders, ownerFolder, pageFolder } from "./page-files.js";
import type { CmsStore } from "./store.js";

/** The types that a browser can show. The rest are downloaded. */
const IMAGE_TYPES: Record<string, string> = {
	png: "image/png",
	jpg: "image/jpeg",
	jpeg: "image/jpeg",
	webp: "image/webp",
	gif: "image/gif",
	avif: "image/avif",
	svg: "image/svg+xml",
};
const DOCUMENTS = /\.(pdf|docx?|xlsx?|pptx?|od[tsp]|epub|zip|mp[34]|m4a|ogg|wav|webm|mov)$/i;

export interface MediaFile {
	filename: string;
	/** Its path in the site. An upload that is not published yet has none. */
	path?: string;
	/** Where the CMS serves it, below the API's address. */
	source: string;
	image: boolean;
	/** The page whose folder has it. A file that every page can use has none. */
	page?: { id: string; title: string };
}

function imageType(filename: string): string | undefined {
	return IMAGE_TYPES[filename.split(".").pop()!.toLowerCase()];
}

/** The images and documents: uploads that wait in a draft, then the pages' files, then the shared ones. */
export function mediaLibrary(store: CmsStore): MediaFile[] {
	const pages = store.summaries();
	const titles = new Map(pages.map(({ id, title, path }) => [id, title || path]));
	const bundles = bundleFolders(pages.map(({ path }) => path));
	const owners = new Map<string, MediaFile["page"]>();
	for (const page of pages) {
		const folder = pageFolder(page.path);
		if (bundles.has(folder) && !owners.has(folder)) owners.set(folder, { id: page.id, title: titles.get(page.id)! });
	}

	const onSite = store
		.gitFiles()
		.filter(({ path }) => imageType(path) || DOCUMENTS.test(path))
		.map(({ path, sha }) => ({
			filename: path.slice(path.lastIndexOf("/") + 1),
			path,
			source: "files/" + sha,
			image: Boolean(imageType(path)),
			page: owners.get(ownerFolder(path, bundles)),
		}));

	const waiting = store.unpublishedUploads().map(({ id, filename, page }) => ({
		filename,
		source: "resources/" + id,
		image: Boolean(imageType(filename)),
		page: { id: page, title: titles.get(page)! },
	}));
	const ofPages = onSite.filter(({ page }) => page);
	const shared = onSite.filter(({ page }) => !page);
	return [...waiting, ...ofPages, ...shared];
}

/** A drawing can take its colours from the site's stylesheet. Alone it needs others, or its lines disappear. */
function withOwnColors(svg: string) {
	return svg.replace(/var\((--[\w-]+)\)/g, (_, name: string) => {
		return `var(${name}, ${/bg|background|surface|paper/.test(name) ? "white" : "currentColor"})`;
	});
}

/** Sends a file that a person uploaded, so nothing in it can run on the CMS's own address. */
export async function fileResponse(filename: string, body: BodyInit, cache: string) {
	const type = imageType(filename);
	const isDrawing = type === IMAGE_TYPES.svg;
	return new Response(isDrawing ? withOwnColors(await new Response(body).text()) : body, {
		headers: {
			"Content-Type": type ?? "application/octet-stream",
			"Content-Disposition": `${type ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(filename)}`,
			// An SVG keeps its own styles, and its scripts stay off.
			"Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
			"X-Content-Type-Options": "nosniff",
			"Cache-Control": cache,
		},
	});
}
