import { diffArrays, diffLines, diffWords } from "diff";
import type { Document } from "./client";
import { frontMatter, type FieldValue } from "./frontMatter";
import { withoutWrapping } from "./wrappedLines";

/** What a comparison reads of a page. */
export type Version = Pick<Document, "source" | "resources">;

export interface Part {
	kind: "same" | "added" | "removed";
	text: string;
}

export interface FieldChange {
	name: string;
	before: FieldValue | null;
	after: FieldValue | null;
}

export interface Changes {
	fields: FieldChange[];
	/** The paragraphs that changed, each with the words that differ. */
	text: Part[][];
	/** Lines that no field shows, such as nested settings. */
	other: Part[];
	files: { filename: string; kind: "added" | "removed" | "replaced" }[];
}

/** Below this share of common text, marking single words would mix two unrelated paragraphs. */
const RELATED = 0.4;
const TIMEOUT = { timeout: 500 };

const unix = (text: string) => text.replaceAll("\r\n", "\n");

function partsOf(changes: { value: string; added?: boolean; removed?: boolean }[]): Part[] {
	return changes.map(({ value, added, removed }) => ({
		kind: added ? "added" : removed ? "removed" : "same",
		text: value,
	}));
}

function compareParagraphs(before: string, after: string): Part[] {
	const whole: Part[] = [
		{ kind: "removed" as const, text: before },
		{ kind: "added" as const, text: after },
	].filter(({ text }) => text);
	if (whole.length < 2) return whole;

	const words = partsOf(diffWords(before, after, TIMEOUT) ?? []);
	const common = words.filter(({ kind }) => kind === "same").reduce((sum, { text }) => sum + text.trim().length, 0);
	return common / Math.max(before.length, after.length) < RELATED ? whole : words;
}

/** Pairs each run of removed paragraphs with the run that took its place. */
function compareBodies(before: string, after: string): Part[][] {
	const paragraphs = (body: string) =>
		withoutWrapping(unix(body))
			.split(/\n{2,}/)
			.map((paragraph) => paragraph.trim())
			.filter(Boolean);
	const runs = diffArrays(paragraphs(before), paragraphs(after));

	const changed: Part[][] = [];
	for (let index = 0; index < runs.length; index++) {
		const run = runs[index];
		if (!run.added && !run.removed) continue;

		const next = runs[index + 1];
		const paired = run.removed && next?.added;
		const removed = run.removed ? run.value : [];
		const added = paired ? next.value : run.added ? run.value : [];
		if (paired) index++;

		for (let row = 0; row < Math.max(removed.length, added.length); row++) {
			changed.push(compareParagraphs(removed[row] ?? "", added[row] ?? ""));
		}
	}
	return changed;
}

function compareLines(before: string, after: string): Part[] {
	if (before === after) return [];
	const whole: Part[] = [
		{ kind: "removed", text: before },
		{ kind: "added", text: after },
	];
	const lines = diffLines(before, after, TIMEOUT);
	return lines ? partsOf(lines).filter(({ kind }) => kind !== "same") : whole;
}

/** The front matter without the fields that a form can show. */
function otherSettings(source: string) {
	let rest = unix(source);
	for (const [name, { type, value }] of frontMatter(rest)!.fields) {
		if (type !== "structure" && value !== null) rest = frontMatter(rest)?.set(name, null, type) ?? rest;
	}
	return rest.slice(0, rest.length - frontMatter(rest)!.body.length);
}

function compareFiles(before: Version, after: Version): Changes["files"] {
	const old = new Map(before.resources.map(({ filename, id }) => [filename, id]));
	const current = new Map(after.resources.map(({ filename, id }) => [filename, id]));
	const removed = [...old.keys()].filter((filename) => !current.has(filename));
	const arrived = [...current].filter(([filename, id]) => old.get(filename) !== id);

	return [
		...arrived.map(([filename]) => ({
			filename,
			kind: old.has(filename) ? ("replaced" as const) : ("added" as const),
		})),
		...removed.map((filename) => ({ filename, kind: "removed" as const })),
	];
}

/** What a person would say changed between two versions of a page. Invalid front matter is compared line by line. */
export function compareVersions(before: Version, after: Version): Changes {
	const files = compareFiles(before, after);
	const [old, current] = [frontMatter(before.source), frontMatter(after.source)];
	if (!old || !current) {
		return { fields: [], text: [], other: compareLines(unix(before.source), unix(after.source)), files };
	}

	const names = new Set([...current.fields.keys(), ...old.fields.keys()]);
	const fields = [...names]
		.map((name) => ({
			name,
			before: old.fields.get(name)?.value ?? null,
			after: current.fields.get(name)?.value ?? null,
		}))
		.filter((change) => JSON.stringify(change.before) !== JSON.stringify(change.after));

	return {
		fields,
		text: compareBodies(old.body, current.body),
		other: compareLines(otherSettings(before.source), otherSettings(after.source)),
		files,
	};
}

export function isEmpty({ fields, text, other, files }: Changes) {
	return !fields.length && !text.length && !other.length && !files.length;
}
