import type { Signed } from "./auth.js";
import { metadata, parameters } from "./metadata.js";
import { locatePage, type ContentLanguage } from "./languages.js";
import type { LivePage } from "./live-page.js";
import { fileResponse, mediaLibrary } from "./media.js";
import { modelId, pageModels } from "./models.js";
import { attachmentProblem, MAX_UPLOAD_BYTES, siteFiles } from "./page-files.js";
import { SiteChangedError, type GitHubSite } from "./github-api.js";
import type { LiveChange } from "./publication-plan.js";
import { cleanNote, suggestNote, type Writer } from "./publication-note.js";
import { PublicationConflict, Publications, type PublishOptions } from "./publications.js";
import { requestFields } from "./request-fields.js";
import { publicationQueue } from "./schedule.js";
import { shortcodeModels } from "./shortcodes.js";
import { Stages } from "./stages.js";
import { Hono, type Context } from "hono";
import type { OutputFile } from "@cms-for-hugo/hugo";
import { ExternalEditConflict, validFilePath, validName, validPagePath } from "./export-plan.js";
import type { ImportedHugoEntry } from "./engine.js";
import { CmsStore, type Page, type Revision } from "./store.js";

export interface CmsRuntime {
	/** Where visitors read the site. Hugo's baseURL is not used, because a test copy keeps the real site's. */
	siteUrl?: string;
	setAlarm?(due: number): Promise<void>;
	/** Renders a draft with Hugo. Absent where Hugo cannot run, such as a Worker. */
	preview?(
		path: string,
		source: string,
		files: Array<{ filename: string; data: ArrayBuffer | Uint8Array }>,
	): Promise<string>;
	/** Reads a published page from the site that visitors see. */
	livePage?(page: { path: string; source: string }, languages: ContentLanguage[]): Promise<LivePage | null>;
	/** Reads one of the files that the last sync or publication found on the site. */
	readFile?(file: { path: string; sha: string }): Promise<BodyInit>;
	assertPublishReady?(): void | Promise<void>;
	/** Writes every published page to a local Hugo folder. Absent where the site is on GitHub. */
	exportPublished?(store: CmsStore): Array<Pick<OutputFile, "path">> | Promise<Array<Pick<OutputFile, "path">>>;
	importHugo?(store: CmsStore): ImportedHugoEntry[] | Promise<ImportedHugoEntry[]>;
	/** The repository that CI builds the site from. Absent for a local folder. Throws until it is configured. */
	github?(): GitHubSite;
	/** Whether people can sign in with GitHub, which proves the account that their commits link to. */
	githubLogin?: boolean;
	/** Suggests what a publication changed. Absent without an AI model. */
	write?: Writer;
}

export class RuntimeUnavailableError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "RuntimeUnavailableError";
	}
}

export type { ImportedHugoEntry };

function data(value: unknown, status = 200): Response {
	return Response.json({ data: value }, { status });
}

function apiError(code: string, message: string, status: number, details?: unknown): Response {
	return Response.json({ error: { code, message, details } }, { status });
}

function pageModel(path: string, source: string, languages: ContentLanguage[]) {
	try {
		return modelId(path, parameters(source), languages);
	} catch {
		return null;
	}
}

function document(store: CmsStore, page: Page, revision: Revision) {
	const resources = revision.attachments.map((id) => ({ id, filename: store.filename(id)! }));
	const languages = store.languages();
	return {
		...page,
		...locatePage(page.path, languages),
		...metadata(revision.source),
		conflict: Boolean(store.conflict(page.id)),
		autosave: revision.id === page.draft && store.isAutosave(page),
		updated: revision.created,
		source: revision.source,
		model: pageModel(page.path, revision.source, languages),
		resources,
		siteFiles: siteFiles(store, page),
		history: store.history(page.id),
	};
}

/** How many other pages of the same kind to try when a page is not on the site yet. */
const MAX_FRAMES = 3;

async function sitePage(store: CmsStore, runtime: CmsRuntime, page: Page) {
	const { source, attachments } = store.version(page.id, page.draft)!;
	if (runtime.preview) {
		const files = attachments.map((id) => store.resource(id)!);
		return { html: await runtime.preview(page.path, source, files), base: null, source, own: true };
	}
	if (!runtime.livePage) return null;

	const languages = store.languages();
	if (page.live) {
		const live = { path: page.path, source: store.version(page.id, page.live)!.source };
		const found = await runtime.livePage(live, languages);
		if (found) return { ...found, source: live.source, own: true };
	}

	const model = pageModel(page.path, source, languages);
	if (!model) return null;
	const similar = store.publishedHeaders().filter((other) => {
		return other.path !== page.path && pageModel(other.path, other.source, languages) === model;
	});
	for (const { path } of similar.slice(0, MAX_FRAMES)) {
		const other = store.list().find((item) => item.path === path)!;
		const live = { path, source: store.version(other.id, other.live!)!.source };
		const found = await runtime.livePage(live, languages);
		if (found) return { ...found, source: live.source, own: false };
	}
	return null;
}

/** Absent when the API runs without sign-in. */
function memberOf(c: Context<Signed>) {
	return c.env?.member;
}

function isIdList(ids: unknown): ids is string[] {
	return Array.isArray(ids) && ids.every((id) => typeof id === "string");
}

export function createCmsApi(store: CmsStore, runtime: CmsRuntime) {
	const app = new Hono<Signed>();
	const api = new Hono<Signed>();

	const publications = new Publications(store, runtime);
	const queue = publicationQueue(store, runtime, publications);
	const stages = new Stages(store);
	let pending = Promise.resolve();

	async function publish(changes: LiveChange[], options: PublishOptions) {
		await runtime.assertPublishReady?.();
		await publications.publish(changes, options);
		for (const { page } of changes) queue.cancel(page);
	}

	async function wake() {
		const operation = pending.then(queue.publishDue);
		pending = operation.catch(() => {});
		await operation;
		await queue.arm(wake);
	}
	if (!runtime.setAlarm) void queue.arm(wake);

	api.use("*", async (c, next) => {
		const origin = c.req.header("Origin");
		if (origin && origin !== new URL(c.req.url).origin) return apiError("FORBIDDEN", "Invalid origin", 403);
		if (c.req.method === "GET") return next();

		const operation = pending.then(next);
		pending = operation.catch(() => {});
		await operation;
	});

	api.get("/pages/:id/schedule", (c) => data(queue.lookup(c.req.param("id")) ?? null));
	api.post("/pages/:id/schedule", async (c) => {
		const page = store.page(c.req.param("id"));
		const { draft, due } = await requestFields(c);
		if (!page || page.draft !== draft) return apiError("STALE", "Reload the latest draft", 409);
		if (due === null) queue.cancel(page.id);
		else {
			if (store.conflict(page.id)) return apiError("CONFLICT", "Review incoming Git changes first.", 409);
			if (typeof due !== "number" || !Number.isSafeInteger(due) || due <= Date.now())
				return apiError("PAST_DATE", "Select a future date", 400);
			await runtime.assertPublishReady?.();
			await queue.schedule(page.id, draft, due);
			try {
				await queue.arm(wake);
			} catch (error) {
				queue.cancel(page.id);
				throw error;
			}
		}
		return data(queue.lookup(page.id) ?? null);
	});

	/** The page as the site shows it, with the Markdown that it was made from. */
	api.get("/pages/:id/site", async (c) => {
		const page = store.page(c.req.param("id"));
		if (!page) return apiError("NOT_FOUND", "Page not found", 404);
		return data(await sitePage(store, runtime, page));
	});

	api.get("/pages", () =>
		data({
			pages: store.summaries(),
			languages: store.languages(),
			canImport: Boolean(runtime.importHugo),
			siteUrl: runtime.siteUrl ?? null,
		}),
	);
	api.get("/models", () => data(pageModels(store.publishedHeaders(), store.languages())));
	api.get("/shortcodes", () => data(shortcodeModels(store.publishedSources())));
	api.get("/pages/:id/conflict", (c) => {
		const page = store.page(c.req.param("id"));
		const review = page && store.conflict(page.id);
		if (!page || !review) return apiError("STALE", "Refresh the page before reviewing.", 409);
		const source = (id: string | null) => (id ? store.version(page.id, id)!.source : null);
		return data({ draft: page.draft, live: page.live, base: source(review.base), remote: source(page.live) });
	});

	api.post("/pages/:id/resolve", async (c) => {
		const { draft, live, choice } = await requestFields(c);
		const page = store.page(c.req.param("id"));
		if (!page || !store.conflict(page.id) || page.draft !== draft || page.live !== live)
			return apiError("STALE", "The review changed. Reload before resolving.", 409);
		if (choice !== "draft" && !(choice === "remote" && live))
			return apiError("VALIDATION", "Select a revision to keep.", 400);
		store.db.transaction(() => {
			if (choice === "remote") {
				store.db.prepare("DELETE FROM autosaves WHERE page = ?").run(page.id);
				store.db.prepare("UPDATE pages SET draft = live WHERE id = ?").run(page.id);
			}
			store.db.prepare("DELETE FROM git_conflicts WHERE page = ?").run(page.id);
			queue.cancel(page.id);
		});
		const updated = store.page(page.id)!;
		return data(document(store, updated, store.version(page.id, updated.draft)!));
	});
	api.post("/pages", async (c) => {
		const { path, source } = await requestFields(c);
		if (typeof path !== "string" || !validPagePath(path) || typeof source !== "string") {
			return apiError("INVALID_PATH", "Use a Markdown path under content/.", 400);
		}
		if (store.list().some((page) => page.path === path)) return apiError("PAGE_EXISTS", "Page already exists", 409);
		const page = store.create(path, source, false, memberOf(c));
		return data(document(store, page, store.version(page.id, page.draft)!), 201);
	});

	api.get("/pages/:id", (c) => {
		const page = store.page(c.req.param("id")!);
		if (!page) return apiError("NOT_FOUND", "Page not found", 404);
		const revision = store.version(page.id, c.req.query("revision") ?? page.draft);
		if (!revision) return apiError("NOT_FOUND", "Revision not found", 404);
		return data(document(store, page, revision));
	});

	api.put("/pages/:id", async (c) => {
		const { source, draft, attachments, autosave } = await requestFields(c);
		const page = store.page(c.req.param("id")!);
		if (!page) return apiError("NOT_FOUND", "Page not found", 404);
		if (draft !== page.draft) return apiError("STALE", "Draft changed. Reload before saving.", 409);
		if (typeof source !== "string" || !isIdList(attachments)) {
			return apiError("VALIDATION", "Send the Markdown source and a list of attachment IDs.", 400);
		}
		const problem = attachmentProblem(store, page, attachments);
		if (problem) return apiError(problem.code, problem.message, 400, problem.details);
		const saved = store.save(page, source, attachments, autosave === true, memberOf(c));
		queue.cancel(page.id);
		return data(document(store, saved, store.version(saved.id, saved.draft)!));
	});

	api.delete("/pages/:id", async (c) => {
		const { draft } = await requestFields(c);
		const page = store.page(c.req.param("id"));
		if (!page) return apiError("NOT_FOUND", "Page not found", 404);
		if (draft !== page.draft) return apiError("STALE", "Draft changed. Reload before deleting.", 409);
		if (store.conflict(page.id)) return apiError("CONFLICT", "Review incoming Git changes first.", 409);
		if (page.live) return apiError("PAGE_PUBLISHED", "Unpublish the page before deleting it.", 409);
		queue.cancel(page.id);
		store.remove(page);
		return data(true);
	});

	api.get("/stages", () => {
		const published = publications.stages();
		const list = stages.list().map((stage) => ({ ...stage, published: published.has(stage.id) }));
		return data({ stages: list, canStage: Boolean(runtime.github) });
	});

	api.post("/stages", async (c) => {
		const { pages } = await requestFields(c);
		if (!runtime.github) return apiError("UNAVAILABLE", "Staging needs a site connected to GitHub.", 503);
		if (!Array.isArray(pages) || !pages.length || pages.length > 20)
			return apiError("VALIDATION", "Choose up to 20 pages", 400);

		const chosen: Page[] = [];
		for (const input of pages) {
			const page = store.page(input.id);
			if (!page || input.draft !== page.draft) return apiError("STALE", "Selection changed. Refresh the library.", 409);
			if (store.conflict(page.id)) return apiError("CONFLICT", "Review incoming Git changes first.", 409);
			if (page.draft === page.live)
				return apiError("NOTHING_TO_STAGE", page.path + " has no changes to stage.", 400, { path: page.path });
			chosen.push(page);
		}

		const site = runtime.github();
		const base = await site.head();
		if (!base || base !== store.gitRevision()) throw new SiteChangedError();

		const id = stages.create(chosen, base);
		try {
			await site.startStage(id);
		} catch (error) {
			const reason = error instanceof Error ? error.message : "GitHub did not start the staging build.";
			stages.report(id, { status: "failed", error: reason });
		}
		return data(
			stages.list().find((stage) => stage.id === id),
			201,
		);
	});

	api.get("/stages/:id/open", (c) => {
		const link = stages.link(c.req.param("id"));
		return link ? c.redirect(link.url) : c.text("This stage is not ready to open.", 404);
	});

	api.post("/stages/:id/link", (c) => {
		const link = stages.link(c.req.param("id"));
		return link ? data(link) : apiError("STAGE_NOT_READY", "This stage is not ready to open.", 404);
	});

	api.post("/stages/:id/publish", async (c) => {
		const id = c.req.param("id");
		const approved = stages.approved(id);
		if (!approved)
			return apiError(
				"STAGE_STALE",
				"This version is not ready, or something changed since. Stage the pages again.",
				409,
			);
		const { note } = await requestFields(c);
		await publish(approved, { stage: id, by: memberOf(c), note: cleanNote(note) });
		return data(true);
	});

	api.get("/publications", () => data({ publications: publications.list(), hasLiveStatus: Boolean(runtime.github) }));

	/** A read, because writes wait for each other and publishing must not wait for a model. */
	api.get("/publication-note", async (c) => {
		const pages = (c.req.queries("page") ?? []).map((id) => store.page(id));
		if (!pages.length || pages.length > 20 || pages.includes(undefined))
			return apiError("VALIDATION", "Choose up to 20 pages", 400);

		const changes = (pages as Page[]).map(({ id, draft }) => ({ page: id, live: draft }));
		return data({ note: runtime.write ? await suggestNote(store, runtime.write, changes) : null });
	});

	api.post("/publications/:id/undo", async (c) => {
		if (!runtime.github) return apiError("UNAVAILABLE", "Undo needs a site connected to GitHub.", 503);
		await publications.undo(c.req.param("id"), memberOf(c));
		return data(true);
	});

	api.post("/bulk", async (c) => {
		const { pages, action, note } = await requestFields(c);
		if (
			!Array.isArray(pages) ||
			!pages.length ||
			pages.length > 20 ||
			(action !== "publish" && action !== "unpublish")
		) {
			return apiError("VALIDATION", "Choose up to 20 pages", 400);
		}
		const current: Page[] = [];
		for (const input of pages) {
			const page = store.page(input.id);
			if (!page || input.draft !== page.draft || input.live !== page.live)
				return apiError("STALE", "Selection changed. Refresh the library.", 409);
			if (store.conflict(page.id)) return apiError("CONFLICT", "Review incoming Git changes first.", 409);
			current.push(page);
		}

		const changes = current.map(({ id, draft }) => ({ page: id, live: action === "publish" ? draft : null }));
		await publish(changes, { by: memberOf(c), note: cleanNote(note) });
		return data(true);
	});

	for (const action of ["publish", "unpublish"]) {
		api.post("/pages/:id/" + action, async (c) => {
			const { draft, live, note } = await requestFields(c);
			const page = store.page(c.req.param("id")!);
			if (!page) return apiError("NOT_FOUND", "Page not found", 404);
			if (draft !== page.draft || live !== page.live) return apiError("STALE", "Page changed. Reload first.", 409);
			if (store.conflict(page.id)) return apiError("CONFLICT", "Review incoming Git changes first.", 409);

			const change = { page: page.id, live: action === "publish" ? page.draft : null };
			await publish([change], { by: memberOf(c), note: cleanNote(note) });
			return data(document(store, store.page(page.id)!, store.version(page.id, page.draft)!));
		});
	}

	/** Whether people type their GitHub username. Where they can sign in with GitHub, that sets it. */
	const canLink = Boolean(runtime.github) && !runtime.githubLogin;

	function profile(member?: string) {
		const author = member && store.authors.get(member);
		return author ? { ...author, canLink } : null;
	}

	api.get("/profile", (c) => data(profile(memberOf(c))));

	api.put("/profile", async (c) => {
		const author = store.authors.get(memberOf(c) ?? "");
		if (!author) return apiError("NOT_FOUND", "Sign in to set how you are credited.", 404);
		const { name, login } = await requestFields(c);
		if (typeof name !== "string" || !name.trim() || name.length > 80 || /[<>\p{Cc}]/u.test(name))
			return apiError("INVALID_NAME", "Use a name of up to 80 characters, without < or >.", 400);

		if (!canLink) {
			if (login) return apiError("VALIDATION", "A username cannot be typed on this CMS.", 400);
			store.authors.update({ ...author, name: name.trim() });
			return data(profile(author.id));
		}

		let account = null;
		if (login) {
			if (typeof login !== "string") return apiError("VALIDATION", "The username must be text.", 400);
			account = await runtime.github!().user(login.trim().replace(/^@/, ""));
			if (!account) return apiError("UNKNOWN_GITHUB_USER", "GitHub has no person with that username.", 400);
		}
		store.authors.update({
			id: author.id,
			name: name.trim(),
			login: account?.login ?? null,
			github: account?.id ?? null,
		});
		return data(profile(author.id));
	});

	api.get("/resources", () =>
		data(store.db.prepare("SELECT id, filename, length(data) AS bytes FROM uploads ORDER BY rowid DESC").all()),
	);

	api.get("/resources/:id", (c) => {
		const file = store.resource(c.req.param("id"));
		if (!file) return apiError("NOT_FOUND", "File not found", 404);
		return fileResponse(file.filename, new Uint8Array(file.data), "private, no-store");
	});

	api.get("/media", () => data(mediaLibrary(store)));

	api.get("/files/:sha", async (c) => {
		const file = store.gitFile(c.req.param("sha"));
		if (!file || !runtime.readFile) return apiError("NOT_FOUND", "File not found", 404);

		const filename = file.path.slice(file.path.lastIndexOf("/") + 1);
		// The address names the content, so a browser can keep the file for good.
		return fileResponse(filename, await runtime.readFile(file), "private, max-age=31536000, immutable");
	});

	api.post("/resources", async (c) => {
		const megabytes = MAX_UPLOAD_BYTES / 1e6;
		const tooLarge = () => apiError("TOO_LARGE", `Files can be up to ${megabytes} MB.`, 413, { megabytes });
		// The form adds under 100 kB around the file. Refuse a larger request before it fills the memory.
		if (Number(c.req.header("Content-Length")) > MAX_UPLOAD_BYTES + 100_000) return tooLarge();

		const file = (await c.req.formData()).get("file");
		if (!(file instanceof File) || !validName(file.name) || !validFilePath("content/" + file.name)) {
			const message = "Choose a file that is not a page or a template and has no / \\ or : in its name.";
			return apiError("INVALID_FILENAME", message, 400);
		}
		if (file.size > MAX_UPLOAD_BYTES) return tooLarge();
		// macOS can send "ó" as two characters, which Git and Hugo treat as another name.
		return data(store.upload(file.name.normalize("NFC"), new Uint8Array(await file.arrayBuffer())), 201);
	});

	if (runtime.importHugo)
		api.post("/import", async () => {
			const pages = await runtime.importHugo!(store);
			return data({ count: pages.length });
		});
	if (runtime.exportPublished) api.post("/export", async () => data({ files: await runtime.exportPublished!(store) }));

	app.route("/admin/api", api);
	app.onError((error) => {
		if (error instanceof ExternalEditConflict) return apiError("EXTERNAL_EDIT_CONFLICT", error.message, 409);
		if (error instanceof SiteChangedError) return apiError("SITE_CHANGED", error.message, 409);
		if (error instanceof PublicationConflict) return apiError(error.code, error.message, 409, error.details);
		if (error instanceof RuntimeUnavailableError) return apiError("NOT_CONFIGURED", error.message, 501);
		if (error instanceof SyntaxError) return apiError("VALIDATION", "Invalid request body.", 400);
		return apiError("INTERNAL", error.message, 500);
	});
	return Object.assign(app, { wake });
}
