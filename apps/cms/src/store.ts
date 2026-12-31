import { Authors, type Author } from "./authors.js";
import { validFilePath } from "./export-plan.js";
import { locatePage, type ContentLanguage } from "./languages.js";
import { metadata } from "./metadata.js";
import { migratePages } from "./migration.js";

export interface SqlStatement {
	run(...params: unknown[]): void;
	get(...params: unknown[]): unknown;
	all(...params: unknown[]): unknown[];
}

export interface SqlDatabase {
	exec(sql: string): void;
	prepare(sql: string): SqlStatement;
	transaction<T>(work: () => T): T;
}

export interface Page {
	id: string;
	path: string;
	draft: string;
	live: string | null;
}

export interface Revision {
	id: string;
	source: string;
	attachments: string[];
	created: string;
}

/** The names of a version's editors, one per line. Names cannot hold a line break. */
const EDITOR_NAMES = `
	(SELECT group_concat(authors.name, char(10)) FROM version_authors
	JOIN authors ON authors.id = version_authors.author WHERE version_authors.version = versions.id)
`;

function nameList(names: string | null) {
	return names ? names.split("\n") : [];
}

export class CmsStore {
	readonly authors: Authors;

	constructor(readonly db: SqlDatabase) {
		this.authors = new Authors(db);
		db.exec(`
			CREATE TABLE IF NOT EXISTS pages (
				id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, draft TEXT NOT NULL, live TEXT
			);
			CREATE TABLE IF NOT EXISTS versions (
				id TEXT PRIMARY KEY, page TEXT NOT NULL REFERENCES pages(id),
				source TEXT NOT NULL, attachments TEXT NOT NULL, created TEXT NOT NULL
			);
			CREATE INDEX IF NOT EXISTS page_history ON versions(page, created DESC);
			CREATE TABLE IF NOT EXISTS autosaves (
				page TEXT PRIMARY KEY REFERENCES pages(id), revision TEXT NOT NULL REFERENCES versions(id)
			);
			CREATE TABLE IF NOT EXISTS version_authors (
				version TEXT NOT NULL, author TEXT NOT NULL, PRIMARY KEY (version, author)
			);
			CREATE TABLE IF NOT EXISTS uploads (
				id TEXT PRIMARY KEY, filename TEXT NOT NULL, data BLOB NOT NULL
			);
			CREATE TABLE IF NOT EXISTS git_head (target TEXT PRIMARY KEY, sha TEXT NOT NULL);
			DROP TABLE IF EXISTS git_pages;
			CREATE TABLE IF NOT EXISTS git_files (path TEXT PRIMARY KEY, sha TEXT NOT NULL);
			CREATE TABLE IF NOT EXISTS git_conflicts (page TEXT PRIMARY KEY, base TEXT);
			CREATE TABLE IF NOT EXISTS content_languages (
				position INTEGER PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL,
				folder TEXT NOT NULL, suffix TEXT NOT NULL
			);
		`);
		migratePages(db);
	}

	summaries() {
		const rows = this.db
			.prepare(
				`
			SELECT pages.*, substr(versions.source, 1, 16384) AS header, versions.created AS updated,
				${EDITOR_NAMES} AS editors,
				EXISTS(SELECT 1 FROM git_conflicts WHERE page = pages.id) AS conflict
			FROM pages JOIN versions ON versions.id = pages.draft
			ORDER BY versions.created DESC, pages.path
		`,
			)
			.all() as (Page & { header: string; updated: string; editors: string | null })[];
		const languages = this.languages();
		return rows.map(({ header, editors, ...page }) => ({
			...page,
			editors: nameList(editors),
			...locatePage(page.path, languages),
			...metadata(header),
		}));
	}

	/** The site's languages, with the default one first. Empty until the first import. */
	languages() {
		return this.db
			.prepare("SELECT code, name, folder, suffix FROM content_languages ORDER BY position")
			.all() as ContentLanguage[];
	}

	setLanguages(languages: ContentLanguage[]) {
		this.db.transaction(() => {
			this.db.prepare("DELETE FROM content_languages").run();
			const insert = this.db.prepare("INSERT INTO content_languages VALUES (?, ?, ?, ?, ?)");
			for (const [position, { code, name, folder, suffix }] of languages.entries())
				insert.run(position, code, name, folder, suffix);
		});
	}

	/** The start of every published page, long enough to hold its front matter. */
	publishedHeaders() {
		return this.db
			.prepare(
				`
			SELECT pages.path, substr(versions.source, 1, 16384) AS source
			FROM pages JOIN versions ON versions.id = pages.live
			ORDER BY pages.path
		`,
			)
			.all() as { path: string; source: string }[];
	}

	publishedSources() {
		const rows = this.db
			.prepare(
				`
			SELECT versions.source FROM pages JOIN versions ON versions.id = pages.live
		`,
			)
			.all() as { source: string }[];
		return rows.map(({ source }) => source);
	}

	list(): Page[] {
		return this.db.prepare("SELECT * FROM pages ORDER BY path").all() as Page[];
	}

	page(id: string): Page | undefined {
		return this.db.prepare("SELECT * FROM pages WHERE id = ?").get(id) as Page | undefined;
	}

	history(page: string) {
		const rows = this.db
			.prepare(
				`SELECT id, created, ${EDITOR_NAMES} AS editors FROM versions WHERE page = ? ORDER BY created DESC, rowid DESC`,
			)
			.all(page) as { id: string; created: string; editors: string | null }[];
		return rows.map((row) => ({ ...row, editors: nameList(row.editors) }));
	}

	/** Everyone whose unpublished work a version holds, in the order they joined it. */
	editors(version: string) {
		return this.db
			.prepare(
				`
			SELECT authors.* FROM version_authors JOIN authors ON authors.id = version_authors.author
			WHERE version_authors.version = ? ORDER BY version_authors.rowid
		`,
			)
			.all(version) as Author[];
	}

	version(page: string, id: string): Revision | undefined {
		const row = this.db.prepare("SELECT * FROM versions WHERE page = ? AND id = ?").get(page, id) as
			(Omit<Revision, "attachments"> & { attachments: string }) | undefined;
		return row && { ...row, attachments: JSON.parse(row.attachments) };
	}

	importPages(entries: [string, string][]) {
		this.db.transaction(() => {
			for (const [path, source] of entries) this.insertPage(path, source, true);
		});
	}

	head(target: string) {
		const row = this.db.prepare("SELECT target, sha FROM git_head").get() as
			{ target: string; sha: string } | undefined;
		if (row && row.target !== target) throw new Error("This workspace is linked to another Git branch.");
		return row?.sha;
	}

	conflict(id: string) {
		return this.db.prepare("SELECT base FROM git_conflicts WHERE page = ?").get(id) as
			{ base: string | null } | undefined;
	}

	sync(target: string, before: string | undefined, sha: string, changes: Map<string, string | null>) {
		this.db.transaction(() => {
			if (this.head(target) !== before) throw new Error("Sync changed. Refresh the library.");
			for (const [path, source] of changes) this.applyRemote(path, source);
			this.db.prepare("INSERT OR REPLACE INTO git_head VALUES (?, ?)").run(target, sha);
		});
	}

	/** Moves to a commit that the CMS made itself. A file without a Git ID was deleted. Call it in a transaction. */
	advance(target: string, sha: string, files: Map<string, string | null>) {
		this.db.prepare("INSERT OR REPLACE INTO git_head VALUES (?, ?)").run(target, sha);
		for (const [path, blob] of files) {
			if (!validFilePath(path)) continue;
			if (blob) this.db.prepare("INSERT OR REPLACE INTO git_files VALUES (?, ?)").run(path, blob);
			else this.db.prepare("DELETE FROM git_files WHERE path = ?").run(path);
		}
	}

	/** The site's files that are not pages, as of the last sync or publication. */
	gitFiles() {
		return this.db.prepare("SELECT * FROM git_files ORDER BY path").all() as { path: string; sha: string }[];
	}

	/** A file of the site by its content. Copies of a file share one ID. */
	gitFile(sha: string) {
		return this.db.prepare("SELECT * FROM git_files WHERE sha = ? LIMIT 1").get(sha) as
			{ path: string; sha: string } | undefined;
	}

	setGitFiles(files: Map<string, string>) {
		this.db.transaction(() => {
			this.db.prepare("DELETE FROM git_files").run();
			const insert = this.db.prepare("INSERT INTO git_files VALUES (?, ?)");
			for (const [path, sha] of files) insert.run(path, sha);
		});
	}

	gitRevision() {
		const head = this.db.prepare("SELECT sha FROM git_head").get() as { sha: string } | undefined;
		return head?.sha;
	}

	private applyRemote(path: string, source: string | null) {
		const page = this.db.prepare("SELECT * FROM pages WHERE path = ?").get(path) as Page | undefined;
		if (!page) {
			if (source !== null) this.insertPage(path, source, true);
			return;
		}

		const base = page.live ? this.version(page.id, page.live) : undefined;
		if ((base?.source ?? null) === source) return;

		// The CMS can stop after GitHub took a publication and before recording it. The draft is then what came back.
		const draft = this.version(page.id, page.draft)!;
		const published = base?.attachments ?? [];
		if (draft.source === source && draft.attachments.every((id) => published.includes(id))) {
			this.setLive(page.id, page.draft);
			return;
		}

		const live = source === null ? null : crypto.randomUUID();
		if (source !== null && live) this.insertVersion(page.id, live, source, base?.attachments ?? []);

		if (page.draft !== page.live || !live) {
			this.db.prepare("INSERT OR IGNORE INTO git_conflicts VALUES (?, ?)").run(page.id, page.live);
		} else {
			this.db.prepare("UPDATE pages SET draft = ? WHERE id = ?").run(live, page.id);
		}
		this.setLive(page.id, live);
	}

	create(path: string, source: string, published = false, author?: string): Page {
		return this.db.transaction(() => {
			const page = this.insertPage(path, source, published);
			if (author) this.credit(page.draft, [author]);
			return page;
		});
	}

	private credit(version: string, authors: string[]) {
		const insert = this.db.prepare("INSERT OR IGNORE INTO version_authors VALUES (?, ?)");
		for (const author of authors) insert.run(version, author);
	}

	private insertPage(path: string, source: string, published: boolean): Page {
		const id = crypto.randomUUID();
		const draft = crypto.randomUUID();
		const live = published ? draft : null;
		this.db.prepare("INSERT INTO pages VALUES (?, ?, ?, ?)").run(id, path, draft, live);
		this.insertVersion(id, draft, source, []);
		return { id, path, draft, live };
	}

	private insertVersion(page: string, id: string, source: string, attachments: string[]) {
		this.db
			.prepare("INSERT INTO versions VALUES (?, ?, ?, ?, ?)")
			.run(id, page, source, JSON.stringify(attachments), new Date().toISOString());
	}

	isAutosave(page: Page) {
		return Boolean(this.db.prepare("SELECT 1 FROM autosaves WHERE page = ? AND revision = ?").get(page.id, page.draft));
	}

	private isPublishedVersion(page: Page, source: string, attachments: string[]) {
		const live = page.live && this.version(page.id, page.live);
		return live ? live.source === source && live.attachments.join() === attachments.join() : false;
	}

	/**
	 * A draft keeps the editors of the unpublished draft that it builds on.
	 * Saving the published text ends the draft, unless a conflict still needs a decision.
	 */
	save(page: Page, source: string, attachments: string[], autosave = false, author?: string) {
		const endsDraft = !this.conflict(page.id) && this.isPublishedVersion(page, source, attachments);
		if (endsDraft && page.live === page.draft) return page;

		const id = endsDraft ? page.live! : crypto.randomUUID();
		this.db.transaction(() => {
			const unpublished = page.live !== page.draft;
			const replace = unpublished && this.isAutosave(page);
			const earlier = unpublished ? this.editors(page.draft).map((editor) => editor.id) : [];

			if (!endsDraft) {
				this.insertVersion(page.id, id, source, attachments);
				this.credit(id, author ? [...earlier, author] : earlier);
			}
			this.db.prepare("UPDATE pages SET draft = ? WHERE id = ?").run(id, page.id);
			if (replace) {
				this.db.prepare("DELETE FROM autosaves WHERE page = ?").run(page.id);
				this.db.prepare("DELETE FROM version_authors WHERE version = ?").run(page.draft);
				this.db.prepare("DELETE FROM versions WHERE id = ?").run(page.draft);
			}
			if (autosave && !endsDraft) this.db.prepare("INSERT INTO autosaves VALUES (?, ?)").run(page.id, id);
		});
		return this.page(page.id)!;
	}

	/** Deletes a page and its history. Its uploads stay, since other pages can use them. */
	remove(page: Page) {
		this.db.transaction(() => {
			this.db.prepare("DELETE FROM autosaves WHERE page = ?").run(page.id);
			this.db
				.prepare("DELETE FROM version_authors WHERE version IN (SELECT id FROM versions WHERE page = ?)")
				.run(page.id);
			this.db.prepare("DELETE FROM versions WHERE page = ?").run(page.id);
			this.db.prepare("DELETE FROM pages WHERE id = ?").run(page.id);
		});
	}

	setLive(page: string, revision: string | null) {
		if (revision) this.db.prepare("DELETE FROM autosaves WHERE page = ? AND revision = ?").run(page, revision);
		this.db.prepare("UPDATE pages SET live = ? WHERE id = ?").run(revision, page);
	}

	/** Keeps the current draft as a version of its own, so that a later autosave does not replace it. */
	keepDraft(page: Page) {
		this.db.prepare("DELETE FROM autosaves WHERE page = ? AND revision = ?").run(page.id, page.draft);
	}

	upload(filename: string, data: Uint8Array) {
		const id = crypto.randomUUID();
		this.db.prepare("INSERT INTO uploads VALUES (?, ?, ?)").run(id, filename, data);
		return { id, filename };
	}

	/** The name alone, without reading the file into memory. */
	filename(id: string) {
		const row = this.db.prepare("SELECT filename FROM uploads WHERE id = ?").get(id) as
			{ filename: string } | undefined;
		return row?.filename;
	}

	/** The uploads that a draft adds to its page. */
	unpublishedUploads() {
		return this.db
			.prepare(
				`
			SELECT uploads.id, uploads.filename, pages.id AS page
			FROM pages
			JOIN versions AS draft ON draft.id = pages.draft
			JOIN json_each(draft.attachments) AS attached
			JOIN uploads ON uploads.id = attached.value
			LEFT JOIN versions AS live ON live.id = pages.live
			WHERE NOT EXISTS (SELECT 1 FROM json_each(coalesce(live.attachments, '[]')) WHERE value = uploads.id)
			ORDER BY draft.created DESC
		`,
			)
			.all() as { id: string; filename: string; page: string }[];
	}

	resource(id: string) {
		return this.db.prepare("SELECT * FROM uploads WHERE id = ?").get(id) as
			{ id: string; filename: string; data: Uint8Array | ArrayBuffer } | undefined;
	}
}
