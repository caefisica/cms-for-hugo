import { title, type Page, type PageModel } from "./client";

export interface Folder {
	path: string;
	label: string;
}

export interface NewPageDraft {
	path: string;
	source: string;
}

const maxNamedFolders = 3;

/** Map each folder with an `_index.md` to that page. */
function sectionPages(pages: Page[]) {
	const sections = new Map<string, Page>();
	for (const page of pages) {
		const folder = /^content\/(.+)\/_index\.md$/.exec(page.path)?.[1];
		if (folder) sections.set(folder, page);
	}
	return sections;
}

/** Name a kind after its layout and the sections that hold it. */
export function kindLabel({ layout, list, folders, section }: PageModel, pages: Page[]) {
	const sections = sectionPages(pages);
	const places = folders.length <= maxNamedFolders ? folders : [section];
	const names = places.map((folder) => {
		const page = sections.get(folder);
		return page ? title(page) : folder || "the top level";
	});

	const kind = (layout ?? (list ? "section" : "page")).replace(/[-_]+/g, " ");
	return kind.charAt(0).toUpperCase() + kind.slice(1) + " in " + names.join(", ");
}

/** A page with no siblings, such as a contact page, is not a kind that people add to. */
export function pageKinds(models: PageModel[]) {
	return models.filter(({ pages }) => pages > 1);
}

/**
 * List where a page of this kind can go. A section at the same depth counts
 * even when it has no such page yet, as with the first exam of a new course.
 */
export function kindFolders({ folders, section }: PageModel, pages: Page[]): Folder[] {
	const sections = sectionPages(pages);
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
	folder: string,
	slug: string,
	heading: string,
	today: string,
): NewPageDraft {
	const file = model.list ? slug + "/_index.md" : model.bundle ? slug + "/index.md" : slug + ".md";
	const dated = model.fields.some(({ name, pages }) => name === "date" && pages >= model.pages / 2);

	// The CMS decides when a page goes live, so a new page is never a Hugo draft.
	const defaults = { ...model.defaults, ...("draft" in model.defaults && { draft: false }) };

	const lines = [yamlLine(["title", heading])];
	if (dated) lines.push("date: " + today);
	lines.push(...Object.entries(defaults).map(yamlLine));

	return { path: ["content", folder, file].filter(Boolean).join("/"), source: pageSource(lines) };
}

export function blankDraft(path: string, heading: string): NewPageDraft {
	return { path: "content/" + path.trim(), source: pageSource([yamlLine(["title", heading])]) };
}
