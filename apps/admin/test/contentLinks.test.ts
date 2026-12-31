import { expect, test } from "bun:test";
import type { Page } from "../src/client";
import {
	contentLinks,
	linkablePages,
	linkMarkdown,
	pageAddress,
	referencedPage,
	webAddress,
} from "../src/contentLinks";

function page(path: string, place: Partial<Page>): Page {
	return {
		id: path,
		path,
		draft: "1",
		live: "1",
		language: "es",
		folder: "",
		name: "",
		list: false,
		bundle: false,
		...place,
	};
}

const teachers = page("content/unmsm/docentes/_index.md", { folder: "unmsm/docentes", name: "_index", list: true });
const post = page("content/blog/012-hola/index.md", { folder: "blog/012-hola", name: "index", bundle: true });
const notes = page("content/apuntes/sólido/7-bandas.md", { folder: "apuntes/sólido", name: "7-bandas" });
const home = page("content/_index.md", { name: "_index", list: true });
const pages = [teachers, post, notes, home];

test("the links of a text are found with the pages they go to", () => {
	const text =
		'See [docentes]({{< relref "unmsm/docentes/_index.md" >}}), ![photo](a.png), \\[no](x) and [a (b)](https://x.org/a_(b) "Title").';
	const links = contentLinks(text);

	expect(links.map(({ text, address, reference }) => [text, address, reference])).toEqual([
		["docentes", '{{< relref "unmsm/docentes/_index.md" >}}', "unmsm/docentes/_index.md"],
		["a (b)", "https://x.org/a_(b)", undefined],
	]);
	for (const link of links) expect(text.slice(link.addressStart, link.addressEnd)).toBe(link.address);
});

test("a page is known by every way that people write its path", () => {
	expect(referencedPage("unmsm/docentes/_index.md", pages)).toBe(teachers);
	expect(referencedPage("/unmsm/docentes/", pages)).toBe(teachers);
	expect(referencedPage("012-hola/index.es.md#final", pages)).toBe(post);
	expect(referencedPage("/apuntes/sólido/7-bandas", pages)).toBe(notes);
	expect(referencedPage("/", pages)).toBe(home);
	expect(referencedPage("nothing", pages)).toBeUndefined();
});

test("a link that the CMS writes leads back to its page", () => {
	for (const page of pages) {
		const [link] = contentLinks(linkMarkdown("text", pageAddress(page)));
		expect(referencedPage(link.reference!, pages)).toBe(page);
	}
});

test("only pages that the site has in the same language can be linked", () => {
	const unpublished = page("content/new.md", { name: "new", live: null });
	const hidden = page("content/hidden.md", { name: "hidden", hidden: true });
	const english = page("content/en/post.md", { name: "post", language: "en" });
	expect(linkablePages([...pages, unpublished, hidden, english], "es")).toEqual(pages);
});

test("a typed address is told from a search", () => {
	expect(webAddress("https://x.org/a_(b)")).toBe("https://x.org/a_%28b%29");
	expect(webAddress(" unmsm.edu.pe/admision ")).toBe("https://unmsm.edu.pe/admision");
	expect(webAddress("ana@unmsm.edu.pe")).toBe("mailto:ana@unmsm.edu.pe");
	for (const search of ["", "docentes", "física 1.5", "1.5", "a b.com"]) expect(webAddress(search)).toBeUndefined();
});
