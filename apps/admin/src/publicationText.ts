import { title, type Page, type Publication } from "./client";

const NAMED = 3;

/** Titles where the page still exists, and paths where it does not. */
export function pageNames(changed: { id: string; path: string }[], pages: Page[]) {
	const names = changed.slice(0, NAMED).map(({ id, path }) => {
		const page = pages.find((candidate) => candidate.id === id);
		return page ? title(page) : path.replace(/^content\//, "");
	});
	const others = changed.length - names.length;
	return names.join(", ") + (others > 0 ? ` and ${others} more` : "");
}

export function publicationName({ action, pages: changed }: Publication, pages: Page[]) {
	const names = pageNames(changed, pages);
	if (action === "undo") return "Undo: " + names;
	return action === "unpublish" ? "Unpublish: " + names : names;
}

const STATES = {
	building: { state: "building", label: "Building the site" },
	live: { state: "good", label: "Live" },
	failed: { state: "failed", label: "Failed" },
	unknown: { state: "unknown", label: "No result reported" },
} as const;

export function publicationState({ status, undone }: Publication) {
	return undone ? ({ state: "undone", label: "Undone" } as const) : STATES[status];
}
