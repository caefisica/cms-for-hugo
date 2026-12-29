import { expect, test } from "bun:test";
import { frontMatter } from "../src/frontMatter";

const body = '## Heading\n\n{{< figure src="image.jpg" >}}\n';

test("YAML title edits preserve comments, lists, shortcodes and CRLF", () => {
	const original = ("---\ntitle: Old # public\ntags: [a, b]\ndraft: false\n---\n" + body).replaceAll("\n", "\r\n");
	const page = frontMatter(original)!;
	const result = page.change(page.fields.get("title")!, "New: title");

	expect(result).toBe(original.replace("Old", '"New: title"'));
	expect(page.writeBody(body)).toBe(original);
	expect(page.change(page.fields.get("draft")!, true)).toBe(original.replace("false", "true"));
});

test("TOML changes preserve table keys and typed timestamps", () => {
	const original = '+++\ntitle = "Old"\ndate = 2026-12-29\n[params]\ntitle = "Nested"\n+++\n' + body;
	const page = frontMatter(original)!;

	expect(page.change(page.fields.get("title")!, "New")).toBe(original.replace("Old", "New"));
	expect(page.writeBody("Updated")).toBe(original.replace(body, "Updated"));
});

test("changing a folded description leaves adjacent fields intact", () => {
	const original = "---\ndescription: >\n  Old text\nweight: 10\n---\n" + body;
	const page = frontMatter(original)!;

	expect(page.change(page.fields.get("description")!, "New")).toBe(original.replace(">\n  Old text", '"New"'));
});

test("invalid front matter and ordinary Markdown dividers stay in source mode", () => {
	expect(frontMatter("---\ntitle: [broken\n---\n")).toBeNull();
	expect(frontMatter("Opening\n---\nMore\n---\n")).toBeNull();
});
