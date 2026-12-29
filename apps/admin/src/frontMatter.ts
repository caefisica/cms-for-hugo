import { isMap, isScalar, parseDocument } from "yaml";
import { parseTOML } from "toml-eslint-parser";

interface Field {
	value: string | boolean;
	start: number;
	end: number;
}

function yamlFields(header: string) {
	const doc = parseDocument(header);
	if (doc.errors.length || (doc.contents && !isMap(doc.contents))) throw new Error("Unsupported YAML");
	const fields = new Map<string, Field>();

	if (isMap(doc.contents)) {
		if (doc.contents.flow) throw new Error("Inline mapping");
		for (const { key, value } of doc.contents.items) {
			if (!isScalar(key) || !isScalar(value) || !value.range || value.anchor || value.tag) continue;
			if (typeof value.value !== "string" && typeof value.value !== "boolean") continue;

			const [start, end] = value.range;
			fields.set(String(key.value), { value: value.value, start, end });
		}
	}
	return fields;
}

function tomlFields(header: string) {
	const fields = new Map<string, Field>();
	for (const item of parseTOML(header).body[0].body) {
		if (item.type !== "TOMLKeyValue" || item.key.keys.length !== 1) continue;
		const key = item.key.keys[0];
		const name = key.type === "TOMLBare" ? key.name : key.value;
		if (item.value.type !== "TOMLValue") continue;

		const { value, range } = item.value;
		if (typeof value === "string" || typeof value === "boolean") {
			fields.set(name, { value, start: range[0], end: range[1] });
		}
	}
	return fields;
}

export function frontMatter(source: string) {
	const match = /^(---|\+\+\+)(\r?\n)([\s\S]*?)^\1(?:\r?\n|$)/m.exec(source);
	if (!match || match.index !== 0) return null;

	const [prefix, marker, newline, header] = match;
	try {
		const fields = marker === "---" ? yamlFields(header) : tomlFields(header);
		const body = source.slice(prefix.length);

		function change(field: Field, value: string | boolean) {
			const start = marker.length + newline.length + field.start;
			const end = marker.length + newline.length + field.end;
			const suffix = source.slice(start, end).endsWith("\n") ? newline : "";
			return source.slice(0, start) + JSON.stringify(value) + suffix + source.slice(end);
		}

		function writeBody(text: string) {
			const separator = prefix.endsWith("\n") || !text ? "" : newline;
			return prefix + separator + text.replaceAll("\n", newline);
		}

		return { fields, body, change, writeBody };
	} catch {
		return null;
	}
}
