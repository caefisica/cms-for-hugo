/** Where Hugo reads the pages of one language: a folder of its own, or a filename suffix such as ".fr". */
export interface ContentLanguage {
	code: string;
	name: string;
	folder: string;
	suffix: string;
}

export const PAGE_EXTENSION = /\.(md|markdown)$/;

/** Used until an import reports the site's languages, and for pages outside all of them. */
const wholeSite: ContentLanguage = { code: "", name: "", folder: "content", suffix: "" };

function languageOf(path: string, languages: ContentLanguage[]) {
	const stem = path.replace(PAGE_EXTENSION, "");
	const matches = languages.filter(({ folder, suffix }) => stem.startsWith(folder + "/") && stem.endsWith(suffix));
	const [closest] = matches.sort((a, b) => b.folder.length - a.folder.length || b.suffix.length - a.suffix.length);
	return closest ?? wholeSite;
}

/** Place a page the way Hugo does, so that a page and its translations share a folder. */
export function locatePage(path: string, languages: ContentLanguage[]) {
	const { code, folder, suffix } = languageOf(path, languages);
	const stem = path.replace(PAGE_EXTENSION, "").slice(folder.length + 1);
	const parts = stem.slice(0, stem.length - suffix.length).split("/");
	const name = parts.pop()!;

	const list = name === "_index";
	return { language: code, folder: parts.join("/"), name, list, bundle: list || name === "index" };
}
