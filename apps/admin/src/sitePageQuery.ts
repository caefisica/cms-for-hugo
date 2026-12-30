import { useQuery } from "@tanstack/react-query";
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
	// A new page takes away the one that a person is writing in, and what they type meanwhile is lost.
	// So a save or a publication does not bring one, and the old page does not stay in view while one loads.
	const [{ live, draft }, setShown] = useState(page);
	const { data, isPending } = useQuery({
		queryKey: ["site", page.id, live, draft],
		queryFn: () => request<LivePage | null>("pages/" + page.id + "/site").catch(() => null),
		enabled: wanted,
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

	return { view, live: data ?? null, loading: wanted && isPending, refresh: () => setShown(page) };
}

export type SiteView = NonNullable<ReturnType<typeof useSitePage>["view"]>;
