import { queryOptions } from "@tanstack/react-query";
import { request, type Document, type Library, type PageModel, type ShortcodeModel } from "./client";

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
