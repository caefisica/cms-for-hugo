import { title, type Page, type Publication } from "./client";
import { ui } from "./interfaceText";

const NAMED = 3;

/** Titles where the page still exists, and paths where it does not. */
export function pageNames(changed: { id: string; path: string }[], pages: Page[]) {
	const names = changed.slice(0, NAMED).map(({ id, path }) => {
		const page = pages.find((candidate) => candidate.id === id);
		return page ? title(page) : path.replace(/^content\//, "");
	});
	const others = changed.length - names.length;
	const named = names.join(", ");
	return others > 0 ? ui.publications.andMore(named, others) : named;
}

export function publicationName({ action, note, pages: changed }: Publication, pages: Page[]) {
	if (note) return note;
	const names = pageNames(changed, pages);
	if (action === "undo") return ui.publications.undoOf(names);
	return action === "unpublish" ? ui.publications.unpublishOf(names) : names;
}

const TAGS = { building: "building", live: "good", failed: "failed", unknown: "unknown", undone: "undone" } as const;

export function publicationState({ status, undone }: Publication) {
	const shown = undone ? "undone" : status;
	return { state: TAGS[shown], label: ui.publications.status[shown] };
}
