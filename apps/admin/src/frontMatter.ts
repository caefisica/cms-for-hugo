import { isMap, isScalar, isSeq, parseDocument, type Pair, type YAMLSeq } from "yaml";
import { parseTOML, type AST } from "toml-eslint-parser";

export type FieldType = "text" | "number" | "boolean" | "date" | "list" | "structure";
export type FieldValue = string | number | boolean | string[];

export interface Field {
	type: FieldType;
	/** Null for a structure, which only Source can edit, and for a key without a value. */
	value: FieldValue | null;
}

interface ListItem {
	value: string;
	text: string;
}

interface Slot extends Field {
	/** Where the entry starts, at the first character of its key. */
	key: number;
	start: number;
	end: number;
	items?: ListItem[];
	block?: boolean;
}

interface Header {
	slots: Map<string, Slot>;
	/** Where a new top-level field can go. */
	insertAt: number;
	separator: string;
}

const structure: Field = { type: "structure", value: null };
const isoDate = /^\d{4}-\d{2}-\d{2}(?:[Tt ].*)?$/;

function scalarField(value: unknown): Field {
	if (typeof value === "string") return { type: isoDate.test(value) ? "date" : "text", value };
	if (typeof value === "number") return { type: "number", value };
	if (typeof value === "boolean") return { type: "boolean", value };
	return structure;
}

/** Editing a list rewrites it, so a list with comments or nested values stays in Source. */
function yamlItems(list: YAMLSeq, header: string): ListItem[] | null {
	if (list.comment || list.commentBefore) return null;

	const items = [];
	for (const item of list.items) {
		if (!isScalar(item) || typeof item.value !== "string" || !item.range) return null;
		if (item.comment || item.commentBefore || item.anchor || item.tag) return null;
		items.push({ value: item.value, text: header.slice(item.range[0], item.range[1]).trimEnd() });
	}
	return items;
}

function yamlSlot({ key, value }: Pair, header: string): [string, Slot] | null {
	if (!isScalar(key) || !key.range) return null;

	const name = String(key.value);
	const colon = header.indexOf(":", key.range[1]) + 1;
	const empty = { key: key.range[0], start: colon, end: colon };

	if (isScalar(value) && value.range && !value.anchor && !value.tag) {
		if (value.value === null) return [name, { ...empty, end: Math.max(colon, value.range[1]), type: "text", value: null }];
		const [start, end] = value.range;
		return [name, { ...empty, ...scalarField(value.value), start, end }];
	}

	const items = isSeq(value) && !value.anchor && !value.tag && yamlItems(value, header);
	if (!items || !isSeq(value) || !value.range) return [name, { ...empty, ...structure }];

	const last = value.items.at(-1);
	const end = !value.flow && isScalar(last) ? last.range![1] : value.range[1];
	const list = { type: "list" as const, value: items.map((item) => item.value), items, block: !value.flow };
	return [name, { ...empty, ...list, start: value.range[0], end }];
}

function yamlHeader(header: string): Header {
	const doc = parseDocument(header);
	if (doc.errors.length || (doc.contents && !isMap(doc.contents))) throw new Error("Unsupported YAML");

	const slots = new Map<string, Slot>();
	if (isMap(doc.contents)) {
		if (doc.contents.flow) throw new Error("Inline mapping");
		for (const pair of doc.contents.items) {
			const slot = yamlSlot(pair, header);
			if (slot) slots.set(...slot);
		}
	}
	return { slots, insertAt: header.length, separator: ": " };
}

function tomlField(node: AST.TOMLContentNode, header: string): Field & { items?: ListItem[] } {
	const text = header.slice(...node.range);
	if (node.type === "TOMLValue") {
		return node.kind.includes("date") ? { type: "date", value: text } : scalarField(node.value);
	}
	if (node.type !== "TOMLArray" || text.includes("#")) return structure;

	const items: ListItem[] = [];
	for (const item of node.elements) {
		if (item.type !== "TOMLValue" || typeof item.value !== "string") return structure;
		items.push({ value: item.value, text: header.slice(...item.range) });
	}
	return { type: "list", value: items.map((item) => item.value), items };
}

function tomlHeader(header: string): Header {
	const slots = new Map<string, Slot>();
	const nodes = parseTOML(header).body[0].body;

	for (const node of nodes) {
		const key = node.key.keys[0];
		const name = key.type === "TOMLBare" ? key.name : key.value;
		const [entryStart, entryEnd] = node.range;

		if (node.type === "TOMLKeyValue" && node.key.keys.length === 1) {
			const [start, end] = node.value.range;
			slots.set(name, { ...tomlField(node.value, header), key: entryStart, start, end });
		} else {
			slots.set(name, { ...structure, key: entryStart, start: entryStart, end: entryEnd });
		}
	}

	const table = nodes.find((node) => node.type === "TOMLTable");
	return { slots, insertAt: table ? table.range[0] : header.length, separator: " = " };
}

function serialize(value: FieldValue, type: FieldType, header = "", slot?: Slot): string {
	if (!Array.isArray(value)) return typeof value === "string" && type !== "date" ? JSON.stringify(value) : String(value);

	const kept = new Map(slot?.items?.map((item) => [item.value, item.text]));
	const items = value.map((item) => kept.get(item) ?? JSON.stringify(item));
	if (!slot?.block || !items.length) return "[" + items.join(", ") + "]";

	const indent = header.slice(header.lastIndexOf("\n", slot.start - 1) + 1, slot.start);
	return items.map((item) => "- " + item).join("\n" + indent);
}

function replace(header: string, slot: Slot, value: FieldValue, type: FieldType) {
	const before = slot.value === null ? " " : "";
	const after = header.slice(slot.start, slot.end).endsWith("\n") ? "\n" : "";
	return header.slice(0, slot.start) + before + serialize(value, type, header, slot) + after + header.slice(slot.end);
}

function remove(header: string, slot: Slot) {
	const endsLine = header.slice(slot.start, slot.end).endsWith("\n");
	const next = endsLine ? slot.end : header.indexOf("\n", slot.end) + 1 || header.length;
	return header.slice(0, slot.key) + header.slice(next);
}

/**
 * Read a page's front matter and edit it one field at a time.
 * Every edit leaves the text of the other fields, and their comments, as it was.
 */
export function frontMatter(source: string) {
	const match = /^(---|\+\+\+)(\r?\n)([\s\S]*?)^\1(?:\r?\n|$)/m.exec(source);
	if (!match || match.index !== 0) return null;

	const [prefix, marker, newline, original] = match;
	const body = source.slice(prefix.length);
	const opening = marker + newline;
	const closing = prefix.slice(opening.length + original.length);

	try {
		const header = original.replaceAll("\r\n", "\n");
		const { slots, insertAt, separator } = marker === "---" ? yamlHeader(header) : tomlHeader(header);

		function edit(name: string, value: FieldValue | null, type: FieldType) {
			const slot = slots.get(name);
			if (slot && value === null) return remove(header, slot);
			if (slot && value !== null) return replace(header, slot, value, type);
			if (value === null) return header;

			const key = /^[\w-]+$/.test(name) ? name : JSON.stringify(name);
			const line = key + separator + serialize(value, type) + "\n";
			return header.slice(0, insertAt) + line + header.slice(insertAt);
		}

		/** Write one field, or remove it with null. A structure, or a field with that value already, is never touched. */
		function set(name: string, value: FieldValue | null, type: FieldType) {
			const field = slots.get(name);
			const unchanged = value !== null && JSON.stringify(field?.value) === JSON.stringify(value);
			if (field?.type === "structure" || unchanged) return source;
			return opening + edit(name, value, type).replaceAll("\n", newline) + closing + body;
		}

		function writeBody(text: string) {
			const gap = prefix.endsWith("\n") || !text ? "" : newline;
			return prefix + gap + text.replaceAll("\n", newline);
		}

		const fields: ReadonlyMap<string, Field> = slots;
		return { fields, body, set, writeBody };
	} catch {
		return null;
	}
}
