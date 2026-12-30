import { expect, test } from "bun:test";
import { locatePage, type ContentLanguage } from "../../cms/src/languages";
import { pageModels } from "../../cms/src/models";
import type { Page } from "../src/client";
import { kindDraft, kindFolders, wholeSite } from "../src/pageKinds";

function published(path: string, ...frontMatter: string[]) {
	return { path: "content/" + path, source: ["---", ...frontMatter, "---", "Text"].join("\n") };
}

function library(samples: { path: string }[], languages: ContentLanguage[]): Page[] {
	return samples.map(({ path }) => ({ id: path, path, draft: "1", live: "1", ...locatePage(path, languages) }));
}

test("a new page takes the shape of the published pages of its kind", () => {
	const exam = (year: number) =>
		published(
			`courses/algebra/${year}/index.md`,
			`title: Exam ${year}`,
			"layout: exam",
			`date: ${year}-01-02`,
			"math: true",
			"draft: false",
		);
	const samples = [
		published("courses/algebra/_index.md", "title: Algebra"),
		published("courses/optics/_index.md", "title: Optics"),
		published("blog/_index.md", "title: Blog"),
		exam(2024),
		exam(2025),
		exam(2026),
	];
	const pages = library(samples, []);
	const model = pageModels(samples, []).find(({ layout }) => layout === "exam")!;

	expect(kindFolders(model, pages, wholeSite).map(({ path }) => path)).toEqual(["courses/algebra", "courses/optics"]);

	expect(kindDraft(model, wholeSite, "courses/optics", "2027", 'Final "B"', "2027-03-04")).toEqual({
		path: "content/courses/optics/2027/index.md",
		source: '---\ntitle: "Final \\"B\\""\ndate: 2027-03-04\nlayout: "exam"\nmath: true\ndraft: false\n---\n\n',
	});
});

const english = { code: "en", name: "English" };
const french = { code: "fr", name: "Français" };

test.each([
	{
		layout: "a folder for each language",
		languages: [
			{ ...english, folder: "content/en", suffix: "" },
			{ ...french, folder: "content/fr", suffix: "" },
		],
		paths: ["en/docs/_index.md", "en/docs/start.md", "en/docs/setup.md", "fr/docs/start.md", "en/blog/hello.md"],
		created: "content/fr/docs/neuf.md",
	},
	{
		layout: "a suffix for each translation",
		languages: [
			{ ...english, folder: "content", suffix: "" },
			{ ...french, folder: "content", suffix: ".fr" },
		],
		paths: ["docs/_index.md", "docs/start.md", "docs/setup.md", "docs/start.fr.md", "blog/hello.md"],
		created: "content/docs/neuf.fr.md",
	},
])("translations share a kind on a site with $layout", ({ languages, paths, created }) => {
	const samples = paths.map((path) => published(path, "title: Page"));
	const kinds = pageModels(samples, languages);
	const docs = kinds.find(({ section, list }) => section === "docs" && !list)!;

	expect(docs.pages).toBe(3);
	expect(kindFolders(docs, library(samples, languages), languages[1]).map(({ path }) => path)).toEqual(["docs"]);
	expect(kindDraft(docs, languages[1], "docs", "neuf", "Neuf", "2027-03-04").path).toBe(created);
});
