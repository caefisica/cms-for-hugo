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
	/** The id of the page model this page belongs to. Null when its front matter is invalid. */
	model: string | null;
	/** Uploads attached to this draft. */
	resources: Resource[];
	/** Files that the site already has in this page's folder. */
	siteFiles: string[];
	history: { id: string; created: string }[];
}

export interface ModelField {
	name: string;
	type: "text" | "long" | "number" | "boolean" | "date" | "list" | "structure";
	pages: number;
	constant: boolean;
	suggestions: string[];
}

/** What published pages of one kind have in common. */
export interface PageModel {
	id: string;
	section: string;
	layout: string | null;
	list: boolean;
	bundle: boolean;
	hasBody: boolean;
	pages: number;
	/** The title of one page of this kind. */
	example: string | null;
	folders: string[];
	defaults: Record<string, unknown>;
	fields: ModelField[];
}

export interface ShortcodeParamModel {
	/** A positional value is named after its index. */
	name: string;
	positional: boolean;
	type: "text" | "long" | "boolean" | "file";
	quoted: boolean;
	required: boolean;
	example: string;
	suggestions: string[];
}

/** How published pages use one shortcode. */
export interface ShortcodeModel {
	name: string;
	percent: boolean;
	uses: number;
	wraps: boolean;
	inline: boolean;
	params: ShortcodeParamModel[];
}

export interface Library {
	pages: Page[];
	canImport: boolean;
}

/** A private copy of the site with the chosen drafts. */
export interface Stage {
	id: string;
	created: number;
	status: "queued" | "building" | "ready" | "failed";
	error: string | null;
	pages: { id: string; path: string }[];
	outdated: boolean;
	published: boolean;
}

/** One change to the site. */
export interface Publication {
	id: string;
	created: number;
	subject: string;
	/** Unknown: the site's CI never reported a result. */
	status: "building" | "live" | "failed" | "unknown";
	/** The address of the CI run that reported the status. */
	run: string | null;
	pages: { id: string; path: string }[];
	undone: boolean;
	canUndo: boolean;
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

export function uploadFile(file: File) {
	const form = new FormData();
	form.set("file", file);
	return request<Resource>("resources", "POST", form);
}
