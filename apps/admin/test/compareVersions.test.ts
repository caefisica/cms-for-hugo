import { expect, test } from "bun:test";
import { compareVersions, isEmpty } from "../src/compareVersions";

const page = (header: string, body: string, resources: { id: string; filename: string }[] = []) => ({
	source: `---\n${header}\n---\n${body}`,
	resources,
});

const marked = (parts: { kind: string; text: string }[], kind: string) =>
	parts
		.filter((part) => part.kind === kind)
		.map(({ text }) => text.trim())
		.join(" ");

test("names the fields that changed, with both values", () => {
	const before = page("title: Horario\ntags: [uno]\ndate: 2026-01-02", "Texto.\n");
	const after = page("title: Horarios\ntags: [uno, dos]\ndate: 2026-01-02\nlead: Nuevo", "Texto.\n");

	expect(compareVersions(before, after)).toEqual({
		fields: [
			{ name: "title", before: "Horario", after: "Horarios" },
			{ name: "tags", before: ["uno"], after: ["uno", "dos"] },
			{ name: "lead", before: null, after: "Nuevo" },
		],
		text: [],
		other: [],
		files: [],
	});
});

test("shows only the paragraphs that changed, and the words in them", () => {
	const before = page("title: A", "Primero.\n\nEl laboratorio abre los lunes de cada mes.\n\nÚltimo.\n");
	const after = page("title: A", "Primero.\n\nEl laboratorio abre los martes de cada mes.\n\nÚltimo.\n\nAñadido.\n");
	const { text } = compareVersions(before, after);

	expect(text).toHaveLength(2);
	expect(marked(text[0], "removed")).toBe("lunes");
	expect(marked(text[0], "added")).toBe("martes");
	expect(text[1]).toEqual([{ kind: "added", text: "Añadido." }]);
});

test("does not report how lines are wrapped or end", () => {
	const long = "Un párrafo de relleno.\n\n".repeat(4000);
	const before = page("title: A", long + "Una línea\nque sigue aquí.\n");
	const rewrapped = page("title: A", long + "Una línea que\nsigue aquí.\n");
	const otherEndings = { ...before, source: before.source.replaceAll("\n", "\r\n") };

	expect(isEmpty(compareVersions(before, rewrapped))).toBe(true);
	expect(isEmpty(compareVersions(before, otherEndings))).toBe(true);
});

test("keeps nested settings and broken front matter visible as lines", () => {
	const nested = compareVersions(page("title: A\nmenu:\n  weight: 1", ""), page("title: B\nmenu:\n  weight: 2", ""));
	expect(nested.fields.map(({ name }) => name)).toEqual(["title"]);
	expect(marked(nested.other, "added")).toBe("weight: 2");

	const broken = compareVersions(page("title: A", "Texto."), page("title: [A", "Texto."));
	expect(marked(broken.other, "added")).toBe("title: [A");
});

test("tells new, replaced and removed files apart", () => {
	const before = page("title: A", "", [
		{ id: "1", filename: "plano.pdf" },
		{ id: "2", filename: "foto.png" },
	]);
	const after = page("title: A", "", [
		{ id: "3", filename: "plano.pdf" },
		{ id: "4", filename: "guia.pdf" },
	]);

	expect(compareVersions(before, after).files).toEqual([
		{ filename: "plano.pdf", kind: "replaced" },
		{ filename: "guia.pdf", kind: "added" },
		{ filename: "foto.png", kind: "removed" },
	]);
});
