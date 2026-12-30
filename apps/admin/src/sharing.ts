import { frontMatter } from "./frontMatter";
import { lettersOf } from "./pageBlocks";
import { textFields, type LivePage } from "./sitePageQuery";

/** What the site says of a page to search engines and to the apps where people share it. */
export interface SharedTags {
	title: string;
	description: string;
	image: string;
}

export interface Sharing extends SharedTags {
	/** True when the site made the description from other text of the page. */
	fromSite: boolean;
	/** Empty while the page is not on the site. */
	address: string;
}

export function readTags({ html, base }: LivePage): SharedTags {
	const page = new DOMParser().parseFromString(html, "text/html");
	const tag = (...names: string[]) => {
		const metas = names.map((name) => page.querySelector(`meta[property="${name}"], meta[name="${name}"]`));
		return metas.map((meta) => meta?.getAttribute("content")?.trim()).find(Boolean) ?? "";
	};

	const image = tag("og:image", "twitter:image");
	const address = image ? URL.parse(image, base ?? undefined) : null;
	return {
		title: page.title.trim(),
		description: tag("description", "og:description"),
		image: address && /^https?:$/.test(address.protocol) ? address.href : "",
	};
}

/** The field that the theme takes its description from. A theme can cut a long text short. */
function describingField(fields: Map<string, string>, description: string) {
	const shown = lettersOf(description);
	if (!shown) return undefined;

	const names = [...fields.keys()].filter((name) => {
		const letters = lettersOf(fields.get(name)!);
		return name !== "title" && (letters === shown || (shown.length > 40 && letters.startsWith(shown)));
	});
	return names.includes("description") ? "description" : names[0];
}

/** Apply a draft to the tags of today, so that a person sees the next version. */
export function shareDraft(source: string, live: LivePage | null, tags: SharedTags | null): Sharing {
	const draft = textFields(source);
	const before = textFields(live?.source ?? "");
	const title = draft.get("title") ?? "";
	const oldTitle = before.get("title");

	const field = tags ? describingField(before, tags.description) : undefined;
	const written = draft.get("description") ?? (field && draft.get(field)) ?? "";
	const fromSite = !written && live?.own && !field ? (tags?.description ?? "") : "";

	return {
		// A site often adds its own name to the title, in the same way on every page.
		title: oldTitle && tags?.title.includes(oldTitle) ? tags.title.replace(oldTitle, () => title) : title,
		description: written || fromSite,
		fromSite: Boolean(fromSite),
		image: live?.own ? (tags?.image ?? "") : "",
		address: live?.own ? (live.base ?? "") : "",
	};
}
