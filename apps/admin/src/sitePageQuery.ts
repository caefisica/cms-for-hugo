import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { request, type Document } from "./client";
import { frontMatter } from "./frontMatter";
import { readSitePage } from "./sitePage";

export interface LivePage {
	html: string;
	/** The Markdown that the site made this page from. */
	source: string;
	/** Null for a site on this computer. */
	base: string | null;
	/** False when the page is not on the site yet, so this is another page of the same kind. */
	own: boolean;
}

export function textFields(source: string) {
	const fields = frontMatter(source)?.fields ?? new Map();
	return new Map([...fields].flatMap(([name, { type, value }]) => (type === "text" && value ? [[name, value]] : [])));
}

/** The page as the site shows it. Null if the site has none that a person could edit. */
export function useSitePage(page: Document, wanted: boolean) {
	// A later draft does not replace the page under a person who is writing in it.
	const [draft, setDraft] = useState(page.draft);
	const { data, isPending, isPlaceholderData } = useQuery({
		queryKey: ["site", page.id, page.live, draft],
		queryFn: () => request<LivePage | null>("pages/" + page.id + "/site").catch(() => null),
		enabled: wanted,
		placeholderData: keepPreviousData,
		staleTime: Infinity,
		gcTime: 0,
	});

	const view = useMemo(() => {
		if (!data) return null;
		const body = (frontMatter(data.source)?.body ?? data.source).replaceAll("\r\n", "\n");
		const site = readSitePage(data.html, body, textFields(data.source));
		if (!site) return null;
		return { site: data.own ? site : { ...site, blocks: [] }, base: data.base, own: data.own };
	}, [data]);

	const loading = wanted && (isPending || (isPlaceholderData && !data));
	return { view, live: data ?? null, loading, refresh: () => setDraft(page.draft) };
}

export type SiteView = NonNullable<ReturnType<typeof useSitePage>["view"]>;
