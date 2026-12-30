import { locatePage, type ContentLanguage } from "./languages.js";
import { markdownBody, parameters } from "./metadata.js";
import { isLong, ranked, reusedValues } from "./values.js";

export type FieldType = "text" | "long" | "number" | "boolean" | "date" | "list" | "structure";

export interface ModelField {
	name: string;
	type: FieldType;
	pages: number;
	/** Every page of the model holds the same value, so an editor rarely needs it. */
	constant: boolean;
	suggestions: string[];
}

export interface PageModel {
	id: string;
	section: string;
	layout: string | null;
	list: boolean;
	bundle: boolean;
	hasBody: boolean;
	pages: number;
	/** The title of one page of this kind. */
	example: string | null;
	/** Folders that hold such pages, inside the folder of any language. */
	folders: string[];
	defaults: Record<string, unknown>;
	fields: ModelField[];
}

interface Sample {
	path: string;
	source: string;
}

interface Member {
	path: string;
	params: Record<string, unknown>;
	hasBody: boolean;
}

const isoDate = /^\d{4}-\d{2}-\d{2}(?:[Tt ].*)?$/;

/** A page's own address inside its language, where a bundle is named after its folder. */
function location(path: string, languages: ContentLanguage[]) {
	const { folder, name, bundle, list } = locatePage(path, languages);
	const parents = folder ? folder.split("/") : [];
	return { folders: bundle ? parents : [...parents, name], bundle, list };
}

function layoutOf(params: Record<string, unknown>) {
	const layout = params.layout ?? params.type;
	return typeof layout === "string" && layout ? layout : null;
}

export function modelId(path: string, params: Record<string, unknown>, languages: ContentLanguage[]) {
	const { folders, list } = location(path, languages);
	return JSON.stringify([folders.length > 1 ? folders[0] : "", folders.length, list, layoutOf(params)]);
}

function fieldType(value: unknown): FieldType {
	if (value instanceof Date) return "date";
	if (typeof value === "boolean") return "boolean";
	if (typeof value === "number") return "number";
	if (Array.isArray(value)) return value.every((item) => typeof item === "string") ? "list" : "structure";
	if (typeof value !== "string") return "structure";
	if (isoDate.test(value)) return "date";
	return isLong(value) ? "long" : "text";
}

function commonType(values: unknown[]): FieldType {
	const types = values.map(fieldType);
	const common = ranked(types)[0];
	return common === "text" && types.includes("long") ? "long" : common;
}

function suggestions(type: FieldType, values: unknown[]) {
	if (type !== "text" && type !== "list") return [];
	return reusedValues(values.flat().filter((value): value is string => typeof value === "string"));
}

function describeField(name: string, members: Member[]): ModelField {
	const values = members.map(({ params }) => params[name]).filter((value) => value !== undefined && value !== null);
	const type = commonType(values);
	const distinct = new Set(values.map((value) => JSON.stringify(value)));
	const constant = type !== "date" && members.length > 2 && values.length === members.length && distinct.size === 1;
	return { name, type, pages: values.length, constant, suggestions: suggestions(type, values) };
}

function describeModel(id: string, members: Member[], languages: ContentLanguage[]): PageModel {
	const [section, , list, layout] = JSON.parse(id) as [string, number, boolean, string | null];
	const names = new Set(members.flatMap(({ params }) => Object.keys(params).filter((name) => params[name] != null)));
	const fields = [...names].map((name) => describeField(name, members)).sort((a, b) => b.pages - a.pages);

	const constants = fields.filter((field) => field.constant).map(({ name }) => [name, members[0].params[name]]);
	const layoutKey = members[0].params.layout === layout ? "layout" : "type";
	const titles = members.map(({ params }) => params.title);
	const locations = members.map(({ path }) => location(path, languages));
	const share = (matching: unknown[]) => matching.length / members.length;

	return {
		id,
		section,
		layout,
		list,
		bundle: share(locations.filter(({ bundle }) => bundle)) >= 0.5,
		hasBody: share(members.filter(({ hasBody }) => hasBody)) >= 0.2,
		pages: members.length,
		example: titles.find((title) => typeof title === "string") ?? null,
		folders: ranked(locations.map(({ folders }) => folders.slice(0, -1).join("/"))),
		defaults: { ...(layout && { [layoutKey]: layout }), ...Object.fromEntries(constants) },
		fields,
	};
}

/**
 * Describe the groups of pages that a site already fills in the same way.
 * Hugo has no schema for front matter, so its published pages are the schema.
 * Translations join the kind of the page they translate.
 */
export function pageModels(samples: Sample[], languages: ContentLanguage[]): PageModel[] {
	const groups = new Map<string, Member[]>();

	for (const { path, source } of samples) {
		let params: Record<string, unknown>;
		try {
			params = parameters(source);
		} catch {
			continue;
		}

		const id = modelId(path, params, languages);
		const member = { path, params, hasBody: markdownBody(source).trim() !== "" };
		const group = groups.get(id);
		if (group) group.push(member);
		else groups.set(id, [member]);
	}

	return [...groups].map(([id, members]) => describeModel(id, members, languages)).sort((a, b) => b.pages - a.pages);
}
