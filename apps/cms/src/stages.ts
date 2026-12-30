import { createHmac, randomBytes } from "node:crypto";
import type { LiveChange } from "./publication-plan.js";
import type { CmsStore, Page } from "./store.js";

export type StageStatus = "queued" | "building" | "ready" | "failed";

interface StagedPage {
	id: string;
	path: string;
	revision: string;
}

interface StageRow {
	id: string;
	base: string;
	key: string;
	pages: string;
	status: StageStatus;
	url: string | null;
	error: string | null;
	created: number;
	updated: number;
}

export interface StageReport {
	status: Exclude<StageStatus, "queued">;
	url?: string;
	error?: string;
}

export interface StageFile {
	path: string;
	/** Where to read the file: a draft's text or an upload. */
	kind: "page" | "upload";
	id: string;
}

const DAY = 24 * 60 * 60 * 1000;
const LINK_LIFETIME = 7 * DAY;
const STAGE_LIFETIME = 14 * DAY;
/** CI that stops before it can report would otherwise leave a stage building forever. */
const BUILD_LIMIT = 30 * 60 * 1000;
const MAX_ERROR_LENGTH = 8000;

/** The gate in actions/stage checks this format. */
export function signTicket(key: string, expires: number) {
	return expires + "." + createHmac("sha256", key).update(String(expires)).digest("hex");
}

/** Sets of drafts that CI builds into a private copy of the site. */
export class Stages {
	constructor(private readonly store: CmsStore) {
		store.db.exec(`
			CREATE TABLE IF NOT EXISTS stages (
				id TEXT PRIMARY KEY, base TEXT NOT NULL, key TEXT NOT NULL, pages TEXT NOT NULL,
				status TEXT NOT NULL, url TEXT, error TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL
			)
		`);
	}

	create(pages: Page[], base: string) {
		const stage = randomBytes(6).toString("hex");
		const key = randomBytes(32).toString("hex");
		const staged: StagedPage[] = pages.map(({ id, path, draft }) => ({ id, path, revision: draft }));
		const now = Date.now();

		this.store.db.transaction(() => {
			for (const page of pages) this.store.keepDraft(page);
			this.store.db
				.prepare("INSERT INTO stages VALUES (?, ?, ?, ?, 'queued', NULL, NULL, ?, ?)")
				.run(stage, base, key, JSON.stringify(staged), now, now);
		});
		return stage;
	}

	list() {
		const rows = this.store.db
			.prepare("SELECT * FROM stages WHERE created > ? ORDER BY created DESC, rowid DESC")
			.all(Date.now() - STAGE_LIFETIME) as StageRow[];
		return rows.map((row) => this.summary(row));
	}

	report(id: string, { status, url, error }: StageReport) {
		if (!this.active(id)) return false;
		this.store.db
			.prepare("UPDATE stages SET status = ?, url = COALESCE(?, url), error = ?, updated = ? WHERE id = ?")
			.run(status, url ?? null, error?.slice(-MAX_ERROR_LENGTH) ?? null, Date.now(), id);
		return true;
	}

	/** What CI needs to build the stage. It reads the files one at a time, since uploads can be large. */
	plan(id: string) {
		const stage = this.active(id);
		if (!stage) return;
		return { base: stage.base, key: stage.key, files: this.files(stage), expired: this.expired() };
	}

	content(id: string, file: string): string | Uint8Array<ArrayBuffer> | undefined {
		const stage = this.active(id);
		const entry = stage && this.files(stage).find((candidate) => candidate.id === file);
		if (!stage || !entry) return;
		if (entry.kind === "upload") return new Uint8Array(this.store.resource(file)!.data);

		const page = this.pages(stage).find(({ revision }) => revision === file)!;
		return this.store.version(page.id, file)!.source;
	}

	/** An address that opens the stage for whoever has it, until it expires. */
	link(id: string) {
		const stage = this.active(id);
		if (stage?.status !== "ready" || !stage.url) return;
		const expires = Math.min(Date.now() + LINK_LIFETIME, stage.created + STAGE_LIFETIME);
		const url = new URL("/.cms-stage", stage.url);
		url.searchParams.set("ticket", signTicket(stage.key, expires));
		return { url: url.href, expires };
	}

	/** The revisions someone could review, unless the site or a draft has changed since. */
	approved(id: string): LiveChange[] | undefined {
		const stage = this.active(id);
		if (stage?.status !== "ready" || this.outdated(stage)) return;
		return this.pages(stage).map(({ id: page, revision }) => ({ page, live: revision }));
	}

	/** Drops expired stages once CI has deleted their copies of the site. */
	forget(ids: string[]) {
		const remove = this.store.db.prepare("DELETE FROM stages WHERE id = ? AND created <= ?");
		for (const id of ids) remove.run(id, Date.now() - STAGE_LIFETIME);
	}

	private expired() {
		const rows = this.store.db
			.prepare("SELECT id FROM stages WHERE created <= ? AND url IS NOT NULL")
			.all(Date.now() - STAGE_LIFETIME) as { id: string }[];
		return rows.map(({ id }) => id);
	}

	private active(id: string) {
		return this.store.db
			.prepare("SELECT * FROM stages WHERE id = ? AND created > ?")
			.get(id, Date.now() - STAGE_LIFETIME) as StageRow | undefined;
	}

	private pages(stage: StageRow) {
		return JSON.parse(stage.pages) as StagedPage[];
	}

	private files(stage: StageRow) {
		const files = new Map<string, StageFile>();
		for (const page of this.pages(stage)) {
			const version = this.store.version(page.id, page.revision);
			// Someone deleted the page after staging it.
			if (!version) continue;

			files.set(page.path, { path: page.path, kind: "page", id: page.revision });
			const folder = page.path.slice(0, page.path.lastIndexOf("/") + 1);
			for (const id of version.attachments) {
				const path = folder + this.store.filename(id)!;
				files.set(path, { path, kind: "upload", id });
			}
		}
		return [...files.values()];
	}

	private summary(stage: StageRow) {
		const pages = this.pages(stage);
		const stalled = ["queued", "building"].includes(stage.status) && stage.updated < Date.now() - BUILD_LIMIT;
		return {
			id: stage.id,
			created: stage.created,
			status: stalled ? ("failed" as const) : stage.status,
			error: stalled ? "The build stopped without a result. Stage the pages again." : stage.error,
			pages: pages.map(({ id, path }) => ({ id, path })),
			outdated: this.outdated(stage),
		};
	}

	/** Whether the site or a chosen draft is no longer what this stage shows. */
	private outdated(stage: StageRow) {
		return (
			stage.base !== this.store.gitRevision() ||
			this.pages(stage).some(({ id, revision }) => this.store.page(id)?.draft !== revision)
		);
	}
}
