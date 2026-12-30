import { expect, test } from "bun:test";
import { shareDraft } from "../src/sharing";

const page = (fields: string) => `---\n${fields}\n---\nText of the page.\n`;
const live = (fields: string, own = true) => ({ html: "", source: page(fields), base: "https://site.test/a/", own });

test("a draft shows in the pattern that the site uses for titles", () => {
	const tags = { title: "Old | My site", description: "", image: "https://site.test/card.png" };
	const share = shareDraft(page("title: Costs $& more"), live("title: Old"), tags);

	expect(share.title).toBe("Costs $& more | My site");
	expect(share.image).toBe(tags.image);
});

test("the description follows the field that the theme reads", () => {
	const tags = { title: "", description: "What the page is about.", image: "" };
	const before = live("title: A\nsummary: What the page is *about*.");

	expect(shareDraft(page("title: A\nsummary: New text"), before, tags).description).toBe("New text");
	const own = shareDraft(page("title: A\nsummary: New text\ndescription: Mine"), before, tags);
	expect(own).toMatchObject({ description: "Mine", fromSite: false });
});

test("a description that the site made is not taken from another page", () => {
	const tags = { title: "Other", description: "Text of the page.", image: "https://site.test/card.png" };

	const same = shareDraft(page("title: A"), live("title: Other"), tags);
	expect(same).toMatchObject({ description: "Text of the page.", fromSite: true });
	const other = shareDraft(page("title: A"), live("title: Other", false), tags);
	expect(other).toEqual({ title: "A", description: "", fromSite: false, image: "", address: "" });
});
