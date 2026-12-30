import type { CmsRuntime } from "./api.js";
import { coAuthorNames, creditAuthors } from "./authors.js";
import { SiteChangedError, type GitHubSite, type Signature } from "./github-api.js";
import { metadata } from "./metadata.js";
import { publicationPlan, type LiveChange } from "./publication-plan.js";
import type { CmsStore } from "./store.js";

/** The request is fine, but the pages are not in a state that can be published or undone. */
export class PublicationConflict extends Error {
	constructor(
		readonly code: string,
		message: string,
		readonly details?: { path: string },
	) {
		super(message);
		this.name = "PublicationConflict";
	}
}

interface PublishedPage {
	id: string;
	path: string;
	before: string | null;
	after: string | null;
}

interface PublicationRow {
	id: string;
	/** The site before and after this publication. */
	parent: string;
	commit_sha: string;
	message: string;
	pages: string;
	files: string;
	stage: string | null;
	/** The publication that this one took back. */
	undoes: string | null;
	status: "building" | "live" | "failed";
	run: string | null;
	created: number;
	updated: number;
	/** The name of the commit's author. Null in rows made when the CMS was the author. */
	author: string | null;
}

export interface DeployReport {
	status: "live" | "failed";
	/** The commit that CI deployed or could not deploy. */
	commit: string;
	/** The address of the CI run. */
	run: string;
}

export interface PublishOptions {
	stage?: string | null;
	/** The member who publishes. */
	by?: string;
	/** What changed, in the words of that member. */
	note?: string;
}

/** CI that stops before it can report would otherwise leave a publication building forever. */
const BUILD_LIMIT = 30 * 60 * 1000;
const LISTED = 30;

/** Puts chosen revisions on the site, follows each change until it is live and can take it back. */
export class Publications {
	constructor(
		private readonly store: CmsStore,
		private readonly runtime: Pick<CmsRuntime, "github" | "exportPublished">,
	) {
		store.db.exec(`
			CREATE TABLE IF NOT EXISTS publications (
				id TEXT PRIMARY KEY, parent TEXT NOT NULL, commit_sha TEXT NOT NULL, message TEXT NOT NULL,
				pages TEXT NOT NULL, files TEXT NOT NULL, stage TEXT, undoes TEXT,
				status TEXT NOT NULL, run TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL,
				author TEXT
			)
		`);
		this.addAuthorColumn();
	}

	/** A store from before commits had people as authors lacks the column. */
	private addAuthorColumn() {
		const { db } = this.store;
		const columns = db.prepare("SELECT name FROM pragma_table_info('publications')").all() as { name: string }[];
		if (!columns.some(({ name }) => name === "author")) db.exec("ALTER TABLE publications ADD COLUMN author TEXT");
	}

	/** Credits the editors of the published text, or the person acting where a change holds no edits. */
	async publish(changes: LiveChange[], { stage = null, by, note = "" }: PublishOptions = {}) {
		this.assertReadable(changes);
		if (!this.runtime.github) return this.publishLocally(changes);

		const files = publicationPlan(this.store, changes);
		if (!files.length) return this.store.db.transaction(() => this.setLive(changes));

		const site = this.runtime.github();
		const parent = await this.syncedCommit(site);
		const pages = this.publishedPages(changes);
		const summary = [note, publishMessage(pages)].filter(Boolean).join("\n\n");
		const { author, message } = creditAuthors(summary, this.contributors(changes, by));
		const result = await site.commit({ parent, message, author, files, upload: (id) => this.upload(id) });
		this.record({ site, parent, ...result, changes, pages, message, author, stage, undoes: null });
	}

	/** Restores the files as they were before the publication, in a commit of its own. The drafts stay. */
	async undo(id: string, by?: string) {
		const row = this.row(id);
		if (!row || row.undoes || this.undone(id))
			throw new PublicationConflict("CANNOT_UNDO", "This publication cannot be undone.");

		const deleted = this.deletedPage(row);
		if (deleted) {
			const message = deleted.path + " was deleted, so this publication cannot be undone.";
			throw new PublicationConflict("UNDO_PAGE_DELETED", message, { path: deleted.path });
		}

		const site = this.runtime.github!();
		const head = await this.syncedCommit(site);
		const [before, after, now] = await Promise.all([row.parent, row.commit_sha, head].map((sha) => site.files(sha)));
		const paths: string[] = JSON.parse(row.files);
		const changed = paths.find((path) => now.get(path) !== after.get(path));
		if (changed) {
			const message = changed + " has changed since. Undo the later publication first.";
			throw new PublicationConflict("UNDO_PAGE_CHANGED", message, { path: changed });
		}

		const files = paths.map((path) => ({ path, content: before.has(path) ? { sha: before.get(path)! } : null }));
		const pages = (JSON.parse(row.pages) as PublishedPage[]).map((page) => ({
			...page,
			before: page.after,
			after: page.before,
		}));
		const changes = pages.map((page) => ({ page: page.id, live: page.after }));
		const reverted = `Undo "${subject(row.message)}"\n\nThis reverts commit ${row.commit_sha}.`;
		const { author, message } = creditAuthors(reverted, this.person(by));
		const result = await site.commit({ parent: head, message, author, files, upload: (upload) => this.upload(upload) });
		this.record({ site, parent: head, ...result, changes, pages, message, author, stage: null, undoes: id });
	}

	private person(id?: string) {
		const author = id && this.store.authors.get(id);
		return author ? [author] : [];
	}

	private contributors(changes: LiveChange[], by?: string) {
		const everyone = changes.flatMap(({ live }) => {
			const editors = live ? this.store.editors(live) : [];
			return editors.length ? editors : this.person(by);
		});
		return [...new Map(everyone.map((author) => [author.id, author])).values()];
	}

	/** A deploy also puts every earlier publication on the site, even one whose own deploy failed or was skipped. */
	async report({ status, commit, run }: DeployReport) {
		const rows = this.recent().filter((row) => row.status !== "live");
		for (const row of rows) {
			const reported =
				row.commit_sha === commit ||
				(status === "live" && (await this.runtime.github!().includes(commit, row.commit_sha)));
			if (!reported) continue;
			this.store.db
				.prepare("UPDATE publications SET status = ?, run = ?, updated = ? WHERE id = ?")
				.run(status, run, Date.now(), row.id);
		}
	}

	list() {
		const rows = this.recent();
		const undone = new Set(rows.map(({ undoes }) => undoes));
		return rows.map((row) => {
			const pages = JSON.parse(row.pages) as PublishedPage[];
			return {
				id: row.id,
				created: row.created,
				updated: row.updated,
				action: row.undoes ? ("undo" as const) : publishAction(pages),
				note: this.note(row, pages),
				authors: [...(row.author ? [row.author] : []), ...coAuthorNames(row.message)],
				status: row.status === "building" && row.created < Date.now() - BUILD_LIMIT ? ("unknown" as const) : row.status,
				run: row.run,
				pages: pages.map(({ id, path }) => ({ id, path })),
				undone: undone.has(row.id),
				canUndo: !row.undoes && !undone.has(row.id) && !this.deletedPage(row),
			};
		});
	}

	private note(row: PublicationRow, pages: PublishedPage[]) {
		const first = subject(row.message);
		return row.undoes || first === subject(publishMessage(pages)) ? null : first;
	}

	/** The stages whose drafts are published. */
	stages() {
		const rows = this.store.db.prepare("SELECT stage FROM publications WHERE stage IS NOT NULL").all() as {
			stage: string;
		}[];
		return new Set(rows.map(({ stage }) => stage));
	}

	/** A page of this publication that the CMS no longer has. An undo would bring back its file but not the page. */
	private deletedPage(row: PublicationRow) {
		return (JSON.parse(row.pages) as PublishedPage[]).find(({ id }) => !this.store.page(id));
	}

	private async publishLocally(changes: LiveChange[]) {
		const before = changes.map(({ page }) => ({ page, live: this.store.page(page)!.live }));
		this.store.db.transaction(() => this.setLive(changes));
		try {
			await this.runtime.exportPublished!(this.store);
		} catch (error) {
			this.store.db.transaction(() => this.setLive(before));
			throw error;
		}
	}

	/** The commit to build on. It must be the one the editor's library shows. */
	private async syncedCommit(site: GitHubSite) {
		const synced = this.store.head(site.target);
		if (!synced || (await site.head()) !== synced) throw new SiteChangedError();
		return synced;
	}

	/** One page with broken front matter stops Hugo from building the whole site. */
	private assertReadable(changes: LiveChange[]) {
		for (const { page, live } of changes) {
			if (!live || !("invalid" in metadata(this.store.version(page, live)!.source))) continue;
			const { path } = this.store.page(page)!;
			throw new PublicationConflict("UNREADABLE_PAGE", path + " has settings that Hugo cannot read. Fix them first.", {
				path,
			});
		}
	}

	private publishedPages(changes: LiveChange[]): PublishedPage[] {
		return changes.map(({ page, live }) => {
			const { id, path, live: before } = this.store.page(page)!;
			return { id, path, before, after: live };
		});
	}

	private upload(id: string) {
		return new Uint8Array(this.store.resource(id)!.data);
	}

	private setLive(changes: LiveChange[]) {
		for (const { page, live } of changes) this.store.setLive(page, live);
	}

	private record(done: {
		site: GitHubSite;
		parent: string;
		commit: string;
		files: Map<string, string | null>;
		changes: LiveChange[];
		pages: PublishedPage[];
		message: string;
		author?: Signature;
		stage: string | null;
		undoes: string | null;
	}) {
		const now = Date.now();
		const { site, parent, commit, files, message, author, stage, undoes } = done;
		this.store.db.transaction(() => {
			this.setLive(done.changes);
			this.store.advance(site.target, commit, files);
			this.store.db
				.prepare("INSERT INTO publications VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'building', NULL, ?, ?, ?)")
				.run(
					crypto.randomUUID(),
					parent,
					commit,
					message,
					JSON.stringify(done.pages),
					JSON.stringify([...files.keys()]),
					stage,
					undoes,
					now,
					now,
					author?.name ?? null,
				);
		});
	}

	private row(id: string) {
		return this.store.db.prepare("SELECT * FROM publications WHERE id = ?").get(id) as PublicationRow | undefined;
	}

	private undone(id: string) {
		return Boolean(this.store.db.prepare("SELECT 1 FROM publications WHERE undoes = ?").get(id));
	}

	private recent() {
		return this.store.db
			.prepare("SELECT * FROM publications ORDER BY created DESC, rowid DESC LIMIT " + LISTED)
			.all() as PublicationRow[];
	}
}

function subject(message: string) {
	return message.split("\n", 1)[0];
}

function publishAction(pages: PublishedPage[]) {
	return pages.some(({ after }) => after) ? ("publish" as const) : ("unpublish" as const);
}

function publishMessage(pages: PublishedPage[]) {
	const action = publishAction(pages) === "publish" ? "Publish" : "Unpublish";
	if (pages.length === 1) return action + " " + pages[0].path;
	return `${action} ${pages.length} pages\n\n` + pages.map(({ path }) => "- " + path).join("\n");
}
