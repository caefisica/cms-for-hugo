export interface Page {
	conflict?: boolean;
	title?: string;
	updated?: string;
	hidden?: boolean;
	invalid?: boolean;
	id: string;
	path: string;
	draft: string;
	live: string | null;
}

export interface Resource {
	id: string;
	filename: string;
}
export interface Document extends Page {
	autosave?: boolean;
	source: string;
	resources: Resource[];
	history: { id: string; created: string }[];
}
export interface Library {
	pages: Page[];
	canImport: boolean;
}

export function title(page: Page) {
	if (page.title) return page.title;
	const parts = page.path.slice(8).split("/");
	const filename = parts.pop()!.replace(/\.md$/, "");
	return ["index", "_index"].includes(filename) ? (parts.pop() ?? "Home") : filename;
}

export function status(page: Page) {
	if (page.conflict) return "Review Git changes";
	if (page.invalid) return "Check source";
	if (page.live === page.draft && page.hidden) return "Hugo draft";
	if (!page.live) return "Draft";
	return page.live === page.draft ? "Published" : "Changes";
}

export async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
	const response = await fetch("/admin/api/" + path, {
		method,
		headers: body instanceof FormData ? {} : { "Content-Type": "application/json" },
		body: body instanceof FormData ? body : JSON.stringify(body),
	});
	const result = await response.json();
	if (!response.ok) throw new Error(result.error.message);
	return result.data;
}
