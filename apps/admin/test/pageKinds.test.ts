import { expect, test } from "bun:test";
import { pageModels } from "../../cms/src/models";
import type { Page } from "../src/client";
import { kindDraft, kindFolders } from "../src/pageKinds";

function published(path: string, ...frontMatter: string[]) {
	return { path: "content/" + path, source: ["---", ...frontMatter, "---", "Text"].join("\n") };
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
	const pages = samples.map(({ path }) => ({ id: path, path, draft: "1", live: "1" })) satisfies Page[];
	const model = pageModels(samples).find(({ layout }) => layout === "exam")!;

	expect(kindFolders(model, pages).map(({ path }) => path)).toEqual(["courses/algebra", "courses/optics"]);

	expect(kindDraft(model, "courses/optics", "2027", 'Final "B"', "2027-03-04")).toEqual({
		path: "content/courses/optics/2027/index.md",
		source: '---\ntitle: "Final \\"B\\""\ndate: 2027-03-04\nlayout: "exam"\nmath: true\ndraft: false\n---\n\n',
	});
});
