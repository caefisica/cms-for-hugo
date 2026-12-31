import { isUnpublished, status, title, type Page, type PageStatus } from "./client";
import { fieldLabel } from "./fieldNames";
import { ui } from "./interfaceText";

/** A choice above the list. "Unpublished" joins new drafts and changed pages. */
export type StatusFilter = "Unpublished" | PageStatus;

const filters: StatusFilter[] = ["Unpublished", "Published", "Hidden", "Check source", "Review Git changes"];
const sorts = ["title", "path"] as const;

/** The list's choices, which its address keeps. */
export interface ListSearch {
	/** A top folder of the site. Empty for the pages outside all of them. */
	folder?: string;
	status?: StatusFilter;
	language?: string;
	q?: string;
	/** Newest first when absent. */
	sort?: (typeof sorts)[number];
	/** Counts from 1, which is left out. */
	page?: number;
}

function text(value: unknown) {
	return value === undefined || value === null ? undefined : String(value);
}

/** Reads an address that a person may have written, so it drops what it does not know. */
export function readListSearch(search: Record<string, unknown>): ListSearch {
	const page = Number(search.page);
	return {
		folder: text(search.folder),
		status: filters.find((name) => name === search.status),
		language: text(search.language) || undefined,
		q: text(search.q) || undefined,
		sort: sorts.find((name) => name === search.sort),
		page: Number.isInteger(page) && page > 1 ? page : undefined,
	};
}

export function topFolder(page: Page) {
	return page.folder.split("/")[0];
}

function hasStatus(page: Page, filter: StatusFilter) {
	return filter === "Unpublished" ? isUnpublished(page) : status(page) === filter;
}

/** Text without case or accents, so that "fisica" finds "Física". */
export function plain(text: string) {
	return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Whether every word appears, in any order. */
export function matchesText(page: Page, query: string) {
	const text = plain(title(page) + " " + page.path);
	return plain(query)
		.split(/\s+/)
		.every((word) => text.includes(word));
}

/** The first pages that match the query. Titles that start with it come first, then those that have it. */
export function searchPages(pages: Page[], query: string, max: number) {
	const wanted = plain(query.trim());
	const rank = (page: Page) => {
		const name = plain(title(page));
		return Number(name.startsWith(wanted)) + Number(name.includes(wanted));
	};
	return pages
		.filter((page) => matchesText(page, wanted))
		.sort((a, b) => rank(b) - rank(a))
		.slice(0, max);
}

/** The pages in the chosen place, before the status filter. */
export function pagesInScope(pages: Page[], { folder, language, q }: ListSearch) {
	return pages.filter(
		(page) =>
			(folder === undefined || topFolder(page) === folder) &&
			(!language || page.language === language) &&
			(!q || matchesText(page, q)),
	);
}

/** The filters that find something, and the chosen one. */
export function statusCounts(pages: Page[], chosen?: StatusFilter) {
	return filters
		.map((filter) => ({ filter, count: pages.filter((page) => hasStatus(page, filter)).length }))
		.filter(({ filter, count }) => count > 0 || filter === chosen);
}

export function arrange(pages: Page[], { status, sort }: ListSearch) {
	const shown = pages.filter((page) => !status || hasStatus(page, status));
	if (sort === "title") return shown.sort((a, b) => title(a).localeCompare(title(b)));
	if (sort === "path") return shown.sort((a, b) => a.path.localeCompare(b.path));
	return shown;
}

export interface Section {
	folder: string;
	label: string;
	pages: number;
	unpublished: number;
}

/** The site's top folders, called what their own page is called. */
export function siteSections(pages: Page[], language?: string): Section[] {
	const groups = Object.groupBy(
		pages.filter((page) => !language || page.language === language),
		topFolder,
	);

	return Object.entries(groups)
		.map(([folder, members = []]) => {
			const own = members.find((page) => page.list && page.folder === folder && page.title);
			return {
				folder,
				label: folder ? own?.title || fieldLabel(folder) : ui.sidebar.topLevel,
				pages: members.length,
				unpublished: members.filter(isUnpublished).length,
			};
		})
		.sort((a, b) => Number(!a.folder) - Number(!b.folder) || a.label.localeCompare(b.label));
}
