import { expect, test } from "bun:test";
import { frontMatter } from "../src/frontMatter";

const body = '## Heading\n\n{{< figure src="image.jpg" >}}\n';

test("YAML edits preserve comments, lists, shortcodes and CRLF", () => {
	const original = ("---\ntitle: Old # public\ntags: [a, b]\ndraft: false\n---\n" + body).replaceAll("\n", "\r\n");
	const page = frontMatter(original)!;

	expect(page.set("title", "New: title", "text")).toBe(original.replace("Old", '"New: title"'));
	expect(page.set("draft", true, "boolean")).toBe(original.replace("false", "true"));
	expect(page.set("tags", ["a", "c"], "list")).toBe(original.replace("[a, b]", '[a, "c"]'));
	expect(page.set("weight", 3, "number")).toBe(original.replace("false\r\n", "false\r\nweight: 3\r\n"));
	expect(page.set("tags", null, "list")).toBe(original.replace("tags: [a, b]\r\n", ""));
	expect(page.writeBody(body)).toBe(original);
});

test("TOML edits keep typed dates and stay above the first table", () => {
	const original = '+++\ntitle = "Old"\ndate = 2026-12-29\n[params]\ntitle = "Nested"\n+++\n' + body;
	const page = frontMatter(original)!;

	expect(page.set("title", "New", "text")).toBe(original.replace("Old", "New"));
	expect(page.set("date", "2027-01-05", "date")).toBe(original.replace("2026-12-29", "2027-01-05"));
	expect(page.set("tags", ["a"], "list")).toBe(original.replace("[params]", 'tags = ["a"]\n[params]'));
	expect(page.set("params", null, "structure")).toBe(original);
	expect(page.writeBody("Updated")).toBe(original.replace(body, "Updated"));
});

test("changing a folded description leaves adjacent fields intact", () => {
	const original = "---\ndescription: >\n  Old text\nweight: 10\n---\n" + body;
	const page = frontMatter(original)!;

	expect(page.set("description", "New", "text")).toBe(original.replace(">\n  Old text", '"New"'));
	expect(page.set("description", null, "text")).toBe(original.replace("description: >\n  Old text\n", ""));
});

test("writing the value that a field already has leaves the file as it was", () => {
	const original = '---\nlead: "Send it before\n  the exam"\ntags: [ a,b ]\n---\n' + body;
	const page = frontMatter(original)!;

	expect(page.set("lead", "Send it before the exam", "text")).toBe(original);
	expect(page.set("tags", ["a", "b"], "list")).toBe(original);
});

test("a block list keeps its indentation and the text of unchanged items", () => {
	const original = "---\nauthors:\n  - 'ana'\n  - luis\ndate:\nlinks:\n  - url: x\n---\n" + body;
	const page = frontMatter(original)!;

	expect(page.set("authors", ["ana", "luis", "eva"], "list")).toBe(original.replace("- luis", '- luis\n  - "eva"'));
	expect(frontMatter(page.set("authors", [], "list"))!.fields.get("authors")!.value).toEqual([]);
	expect(page.set("date", "2026-12-29", "date")).toBe(original.replace("date:", "date: 2026-12-29"));
	expect(page.set("links", ["x"], "list")).toBe(original);
});

test("invalid front matter and ordinary Markdown dividers stay in source mode", () => {
	expect(frontMatter("---\ntitle: [broken\n---\n")).toBeNull();
	expect(frontMatter("Opening\n---\nMore\n---\n")).toBeNull();
});
