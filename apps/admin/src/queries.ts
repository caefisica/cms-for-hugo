import { queryOptions } from "@tanstack/react-query";
import { request, type Document, type Library } from "./client";

export const libraryQuery = queryOptions({
	queryKey: ["pages"],
	queryFn: () => request<Library>("pages"),
});

export function articleQuery(id: string) {
	return queryOptions({
		queryKey: ["content", id],
		queryFn: () => request<Document>("pages/" + id),
		refetchOnWindowFocus: false,
	});
}
