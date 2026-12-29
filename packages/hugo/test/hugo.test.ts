import { describe, expect, test } from "bun:test";
import {
	materializeHugo,
	parseExportManifest,
	parseHugoMarkdown,
	portableTextToMarkdown,
	reconcileExport,
	type MaterializedContentItem,
} from "../src/index.ts";

describe("portableTextToMarkdown", () => {
	test("renders formatted text, links and shortcodes", () => {
		const markdown = portableTextToMarkdown([
			{
				_type: "block",
				style: "h2",
				children: [{ _type: "span", text: "Release notes", marks: [] }],
			},
			{
				_type: "block",
				style: "normal",
				markDefs: [{ _key: "link1", _type: "link", href: "https://example.test" }],
				children: [
					{ _type: "span", text: "Read ", marks: [] },
					{ _type: "span", text: "the post", marks: ["strong", "link1"] },
				],
			},
			{
				_type: "shortcode",
				name: "pdf",
				attributes: { file: "guide.pdf", title: "Guide", open: true },
			},
		]);

		expect(markdown).toContain("## Release notes");
		expect(markdown).toContain("Read [**the post**](https://example.test)");
		expect(markdown).toContain('{{< pdf file="guide.pdf" open=true title="Guide" >}}');
	});
});

describe("materializeHugo", () => {
	test("materializes only published items and page resources", () => {
		const items: MaterializedContentItem[] = [
			{
				id: "1",
				collection: "posts",
				slug: "hello",
				status: "published",
				data: {
					title: "Hello",
					date: "2026-01-02T03:04:05Z",
					lead: "A test",
					body: [{ _type: "block", children: [{ _type: "span", text: "Body", marks: [] }] }],
				},
				resources: [{ filename: "guide.pdf", content: "JVBERi0x", encoding: "base64" }],
			},
			{
				id: "2",
				collection: "posts",
				slug: "draft",
				status: "draft",
				data: { title: "Draft", body: [] },
			},
		];
		const files = materializeHugo(items, {
			collections: [{ collection: "posts", bodyField: "body", resourceFields: ["pdf"] }],
		});
		const byPath = new Map(files.map((file) => [file.path, file]));

		expect(byPath.has("content/posts/hello/index.md")).toBe(true);
		expect(byPath.has("content/posts/draft.md")).toBe(false);
		expect(String(byPath.get("content/posts/hello/index.md")?.content)).toContain('title: Hello');
		expect(String(byPath.get("content/posts/hello/index.md")?.content)).toContain("Body");
		expect(byPath.get("content/posts/hello/guide.pdf")?.content).toBeInstanceOf(Uint8Array);
		expect(byPath.has(".cms-for-hugo/export-manifest.json")).toBe(true);
	});
});

describe("import and reconciliation", () => {
	test("parses front matter and detects outside edits", () => {
		const imported = parseHugoMarkdown('---\ntitle: Hello\n---\n\n{{< pdf file="a.pdf" >}}\n');
		expect(imported.frontMatter.title).toBe("Hello");
		expect(imported.bodyMarkdown).toContain("pdf");

		const files = materializeHugo(
			[
				{
					id: "1",
					collection: "posts",
					slug: "hello",
					status: "published",
					data: { title: "Hello", body: imported.bodyPortableText },
				},
			],
			{ collections: [{ collection: "posts" }] },
		);
		const actual = new Map(files.filter((file) => !file.path.startsWith(".cms-for-hugo/")).map((file) => [file.path, file.content]));
		const manifest = parseExportManifest(String(files.find((file) => file.path.endsWith("export-manifest.json"))?.content));
		expect(reconcileExport(manifest, actual).modified).toEqual([]);

		actual.set("content/posts/hello.md", "outside edit");
		expect(reconcileExport(manifest, actual).modified).toEqual(["content/posts/hello.md"]);
	});
});
