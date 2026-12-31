import { ui } from "./interfaceText";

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
	/** The code of the page's language. */
	language: string;
	/** The folder that holds the file, inside the language's folder. Empty at the top. */
	folder: string;
	/** The filename without its extension and language suffix. */
	name: string;
	/** An _index page, which stands for its section. */
	list: boolean;
	/** An index page, which has a folder of its own. */
	bundle: boolean;
	/** Whose work the current draft holds. Absent on a single document. */
	editors?: string[];
}

/** Where Hugo reads the pages of one language. */
export interface ContentLanguage {
	code: string;
	name: string;
	folder: string;
	suffix: string;
}

export interface Resource {
	id: string;
	filename: string;
}
/** An image or document of the site, or an upload that waits in a draft. */
export interface MediaFile {
	filename: string;
	/** Its path in the site. An upload that is not published yet has none. */
	path?: string;
	/** Where to load it, below the API's address. */
	source: string;
	image: boolean;
	/** The page whose folder has it. A file that every page can use has none. */
	page?: { id: string; title: string };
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
	history: { id: string; created: string; editors: string[] }[];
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
	/** Folders that hold such pages, inside the folder of any language. */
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
	/** The default language comes first. Empty until the first import. */
	languages: ContentLanguage[];
	canImport: boolean;
	/** Where visitors read the site, when the CMS knows it. */
	siteUrl: string | null;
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
	action: "publish" | "unpublish" | "undo";
	/** What changed, in the words of the person who published it. */
	note: string | null;
	authors: string[];
	/** Unknown: the site's CI never reported a result. */
	status: "building" | "live" | "failed" | "unknown";
	/** The address of the CI run that reported the status. */
	run: string | null;
	pages: { id: string; path: string }[];
	undone: boolean;
	canUndo: boolean;
}

/** How commits name the person who is signed in. */
export interface Profile {
	id: string;
	name: string;
	/** The GitHub account that commits link to. */
	login: string | null;
	github: number | null;
	/** Whether the person types their GitHub username. Connecting a GitHub account sets it elsewhere. */
	canLink: boolean;
}

export function title(page: Page) {
	if (page.title) return page.title;
	return page.bundle ? page.folder.split("/").at(-1) || ui.home : page.name;
}

/** Also the names of the list's filters in its address. The interface shows ui.status instead. */
export type PageStatus = "Published" | "Draft" | "Changes" | "Hidden" | "Check source" | "Review Git changes";

/** Whether the draft holds work that the site does not have. */
export function isUnpublished(page: Page) {
	return page.draft !== page.live && !page.conflict;
}

export function status(page: Page): PageStatus {
	if (page.conflict) return "Review Git changes";
	if (page.invalid) return "Check source";
	if (page.live === page.draft && page.hidden) return "Hidden";
	if (!page.live) return "Draft";
	return page.live === page.draft ? "Published" : "Changes";
}

export async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
	const unreachable = () => {
		throw new Error(ui.unreachable);
	};
	const response = await fetch("/admin/api/" + path, {
		method,
		headers: body instanceof FormData ? {} : { "Content-Type": "application/json" },
		body: body instanceof FormData ? body : JSON.stringify(body),
	}).catch(unreachable);
	const result = await response.json().catch(unreachable);
	if (!response.ok) {
		const { code, message, details = {} } = result.error;
		throw new Error(ui.errors[code]?.(details) ?? message);
	}
	return result.data;
}

export function uploadFile(file: File) {
	const form = new FormData();
	form.set("file", file);
	return request<Resource>("resources", "POST", form);
}
