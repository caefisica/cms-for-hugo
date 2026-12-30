import { queryOptions } from "@tanstack/react-query";
import { request, type Document, type Library, type PageModel, type ShortcodeModel, type Stage } from "./client";

export const stagesQuery = queryOptions({
	queryKey: ["stages"],
	queryFn: () => request<{ stages: Stage[]; canStage: boolean }>("stages"),
	staleTime: 0,
	refetchInterval: ({ state }) =>
		state.data?.stages.some(({ status }) => status === "queued" || status === "building") ? 5000 : false,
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

export const shortcodesQuery = queryOptions({
	queryKey: ["shortcodes"],
	queryFn: () => request<ShortcodeModel[]>("shortcodes"),
	refetchOnWindowFocus: false,
});

export function articleQuery(id: string) {
	return queryOptions({
		queryKey: ["content", id],
		queryFn: () => request<Document>("pages/" + id),
		refetchOnWindowFocus: false,
	});
}
