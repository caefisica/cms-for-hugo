import { queryOptions, type QueryClient } from "@tanstack/react-query";
import {
	request,
	type Document,
	type Library,
	type MediaFile,
	type PageModel,
	type Profile,
	type Publication,
	type ShortcodeModel,
	type Stage,
} from "./client";

export const publicationsQuery = queryOptions({
	queryKey: ["publications"],
	queryFn: () => request<{ publications: Publication[]; hasLiveStatus: boolean }>("publications"),
	staleTime: 0,
	refetchInterval: ({ state }) => (state.data?.publications.some(({ status }) => status === "building") ? 5000 : false),
});

export const stagesQuery = queryOptions({
	queryKey: ["stages"],
	queryFn: () => request<{ stages: Stage[]; canStage: boolean }>("stages"),
	staleTime: 0,
	refetchInterval: ({ state }) =>
		state.data?.stages.some(({ status }) => status === "queued" || status === "building") ? 5000 : false,
});

export const profileQuery = queryOptions({
	queryKey: ["profile"],
	queryFn: () => request<Profile | null>("profile"),
	refetchOnWindowFocus: false,
});

export const libraryQuery = queryOptions({
	queryKey: ["pages"],
	queryFn: () => request<Library>("pages"),
});

export const modelsQuery = queryOptions({
	queryKey: ["models"],
	queryFn: () => request<PageModel[]>("models"),
	refetchOnWindowFocus: false,
});

export const mediaQuery = queryOptions({
	queryKey: ["media"],
	queryFn: () => request<MediaFile[]>("media"),
	staleTime: 0,
});

export const shortcodesQuery = queryOptions({
	queryKey: ["shortcodes"],
	queryFn: () => request<ShortcodeModel[]>("shortcodes"),
	refetchOnWindowFocus: false,
});

/** Reloads what a sync, a publication or an undo can change. */
export async function refreshSite(client: QueryClient) {
	const queries = [libraryQuery, modelsQuery, stagesQuery, publicationsQuery, mediaQuery, { queryKey: ["content"] }];
	await Promise.all(queries.map(({ queryKey }) => client.invalidateQueries({ queryKey })));
}

export function articleQuery(id: string) {
	return queryOptions({
		queryKey: ["content", id],
		queryFn: () => request<Document>("pages/" + id),
		refetchOnWindowFocus: false,
	});
}

/** One saved version of a page. Its text never changes. */
export function revisionQuery(id: string, revision: string) {
	return queryOptions({
		queryKey: ["content", id, "revision", revision],
		queryFn: () => request<Document>("pages/" + id + "?revision=" + revision),
		staleTime: Infinity,
	});
}
