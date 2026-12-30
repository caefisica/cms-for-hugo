import { title, type ContentLanguage, type Page, type PageModel } from "./client";
import { ui } from "./interfaceText";

export interface Folder {
	path: string;
	label: string;
}

export interface NewPageDraft {
	path: string;
	source: string;
}

const maxNamedFolders = 3;

/** A site that has not been imported has no languages, only the content folder. */
export const wholeSite: ContentLanguage = { code: "", name: "", folder: "content", suffix: "" };

/** Map each section to its page, in this language where it is translated. */
function sectionPages(pages: Page[], language: ContentLanguage) {
	const sections = new Map<string, Page>();
	for (const page of pages) {
		if (!page.list || !page.folder) continue;
		if (page.language === language.code || !sections.has(page.folder)) sections.set(page.folder, page);
	}
	return sections;
}

/** Name a kind after its layout and the sections that hold it. */
export function kindLabel({ layout, list, folders, section }: PageModel, pages: Page[], language: ContentLanguage) {
	const sections = sectionPages(pages, language);
	const places = folders.length <= maxNamedFolders ? folders : [section];
	const names = places.map((folder) => {
		const page = sections.get(folder);
		return page ? title(page) : folder || ui.newPage.topLevel;
	});

	const kind = (layout ?? (list ? ui.newPage.sectionKind : ui.newPage.pageKind)).replace(/[-_]+/g, " ");
	return ui.newPage.kindIn(kind.charAt(0).toUpperCase() + kind.slice(1), names.join(", "));
}

/** A page with no siblings, such as a contact page, is not a kind that people add to. */
export function pageKinds(models: PageModel[]) {
	return models.filter(({ pages }) => pages > 1);
}

/**
 * List where a page of this kind can go. A section at the same depth counts
 * even when it has no such page yet, as with the first exam of a new course.
 */
export function kindFolders({ folders, section }: PageModel, pages: Page[], language: ContentLanguage): Folder[] {
	const sections = sectionPages(pages, language);
	const depth = (folder: string) => folder.split("/").length;
	const depths = new Set(folders.map(depth));
	const siblings = [...sections.keys()].filter(
		(folder) => section && folder.split("/")[0] === section && depths.has(depth(folder)),
	);

	return [...new Set([...folders, ...siblings])]
		.map((path) => {
			const page = sections.get(path);
			return { path, label: page ? title(page) + " (" + path + ")" : path };
		})
		.sort((a, b) => a.label.localeCompare(b.label));
}

export function pageSlug(text: string) {
	return text
		.normalize("NFKD")
		.toLowerCase()
		.replace(/\p{Mark}/gu, "")
		.replace(/[^\p{Letter}\p{Number}]+/gu, "-")
		.replace(/^-|-$/g, "");
}

function pageSource(lines: string[]) {
	return "---\n" + lines.join("\n") + "\n---\n\n";
}

/** JSON is valid YAML, so any value from the API fits on one line. */
function yamlLine([name, value]: [string, unknown]) {
	return name + ": " + JSON.stringify(value);
}

export function kindDraft(
	model: PageModel,
	language: ContentLanguage,
	folder: string,
	slug: string,
	heading: string,
	today: string,
): NewPageDraft {
	const name = model.list ? slug + "/_index" : model.bundle ? slug + "/index" : slug;
	const file = name + language.suffix + ".md";
	const dated = model.fields.some(({ name, pages }) => name === "date" && pages >= model.pages / 2);

	// The CMS decides when a page goes live, so a new page is never a Hugo draft.
	const defaults = { ...model.defaults, ...("draft" in model.defaults && { draft: false }) };

	const lines = [yamlLine(["title", heading])];
	if (dated) lines.push("date: " + today);
	lines.push(...Object.entries(defaults).map(yamlLine));

	return { path: [language.folder, folder, file].filter(Boolean).join("/"), source: pageSource(lines) };
}

export function blankDraft(language: ContentLanguage, path: string, heading: string): NewPageDraft {
	return { path: language.folder + "/" + path.trim(), source: pageSource([yamlLine(["title", heading])]) };
}
