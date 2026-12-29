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

export interface CollectionRow {
	id: string;
	slug: string;
	label: string;
	labelSingular: string;
	description?: string;
	supports: string[];
	hasSeo: boolean;
	urlPattern?: string;
	routable: boolean;
	titleField?: string;
	dateField?: string;
	hidden: boolean;
	createdAt: string;
	updatedAt: string;
}

export interface FieldRow {
	id: string;
	collectionId: string;
	slug: string;
	label: string;
	type: string;
	required: boolean;
	sortOrder: number;
	createdAt: string;
}

export interface ContentRow {
	id: string;
	type: string;
	slug: string | null;
	status: string;
	locale: string;
	translationGroup: string | null;
	data: Record<string, unknown>;
	authorId: string | null;
	primaryBylineId: string | null;
	createdAt: string;
	updatedAt: string;
	publishedAt: string | null;
	scheduledAt: string | null;
	liveRevisionId: string | null;
	draftRevisionId: string | null;
	deletedAt: string | null;
	_rev: string;
}

export interface MediaRow {
	id: string;
	filename: string;
	mimeType: string;
	storageKey: string;
	size: number;
	data: Uint8Array;
	authorId: string | null;
	createdAt: string;
}

function now(): string {
	return new Date().toISOString();
}

function parseJson<T>(value: unknown, fallback: T): T {
	if (typeof value !== "string") return fallback;
	try {
		return JSON.parse(value) as T;
	} catch {
		return fallback;
	}
}

function asRecord(value: unknown): Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export class CmsStore {
	readonly db: SqlDatabase;

	constructor(db: SqlDatabase) {
		this.db = db;
		this.migrate();
		this.seed();
	}

	private migrate(): void {
		this.db.exec(`
			CREATE TABLE IF NOT EXISTS collections (
				id TEXT PRIMARY KEY,
				slug TEXT NOT NULL UNIQUE,
				label TEXT NOT NULL,
				label_singular TEXT NOT NULL,
				description TEXT,
				supports_json TEXT NOT NULL,
				has_seo INTEGER NOT NULL DEFAULT 0,
				url_pattern TEXT,
				routable INTEGER NOT NULL DEFAULT 1,
				title_field TEXT,
				date_field TEXT,
				hidden INTEGER NOT NULL DEFAULT 0,
				created_at TEXT NOT NULL,
				updated_at TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS fields (
				id TEXT PRIMARY KEY,
				collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
				slug TEXT NOT NULL,
				label TEXT NOT NULL,
				type TEXT NOT NULL,
				required INTEGER NOT NULL DEFAULT 0,
				sort_order INTEGER NOT NULL,
				created_at TEXT NOT NULL,
				UNIQUE(collection_id, slug)
			);
			CREATE TABLE IF NOT EXISTS content (
				id TEXT PRIMARY KEY,
				collection TEXT NOT NULL,
				slug TEXT,
				status TEXT NOT NULL,
				locale TEXT NOT NULL,
				translation_group TEXT,
				data_json TEXT NOT NULL,
				author_id TEXT,
				created_at TEXT NOT NULL,
				updated_at TEXT NOT NULL,
				published_at TEXT,
				scheduled_at TEXT,
				live_revision_id TEXT,
				draft_revision_id TEXT,
				deleted_at TEXT
			);
			CREATE INDEX IF NOT EXISTS content_collection_updated ON content(collection, updated_at DESC);
			CREATE TABLE IF NOT EXISTS revisions (
				id TEXT PRIMARY KEY,
				content_id TEXT NOT NULL REFERENCES content(id) ON DELETE CASCADE,
				collection TEXT NOT NULL,
				slug TEXT,
				data_json TEXT NOT NULL,
				author_id TEXT,
				created_at TEXT NOT NULL
			);
			CREATE INDEX IF NOT EXISTS revisions_content ON revisions(content_id, created_at DESC);
			CREATE TABLE IF NOT EXISTS hugo_sources (
				content_id TEXT PRIMARY KEY REFERENCES content(id) ON DELETE CASCADE,
				path TEXT NOT NULL UNIQUE,
				markdown TEXT NOT NULL,
				revision_id TEXT NOT NULL
			);
			CREATE TABLE IF NOT EXISTS media (
				id TEXT PRIMARY KEY,
				filename TEXT NOT NULL,
				mime_type TEXT NOT NULL,
				storage_key TEXT NOT NULL UNIQUE,
				size INTEGER NOT NULL,
				data BLOB NOT NULL,
				author_id TEXT,
				created_at TEXT NOT NULL
			);
		`);
	}

	private seed(): void {
		const existing = this.db.prepare("SELECT id FROM collections WHERE slug = ?").get("posts");
		if (existing) return;
		const timestamp = now();
		this.db
			.prepare(
				`INSERT INTO collections (id, slug, label, label_singular, supports_json, has_seo, routable, title_field, date_field, created_at, updated_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.run(
				"col_posts",
				"posts",
				"Posts",
				"Post",
				JSON.stringify(["revisions", "scheduling"]),
				0,
				1,
				"title",
				"date",
				timestamp,
				timestamp,
			);
		const fields = [
			["field_posts_title", "title", "Title", "string", 1],
			["field_posts_date", "date", "Date", "datetime", 0],
			["field_posts_description", "description", "Description", "text", 0],
			["field_posts_lead", "lead", "Lead", "text", 0],
			["field_posts_tags", "tags", "Tags", "multiSelect", 0],
			["field_posts_body", "body", "Body", "portableText", 1],
			["field_posts_pdf", "pdf", "PDF", "file", 0],
		] as const;
		fields.forEach(([id, slug, label, type, required], index) => {
			this.db
				.prepare(
					"INSERT INTO fields (id, collection_id, slug, label, type, required, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
				)
				.run(id, "col_posts", slug, label, type, required, index, timestamp);
		});
	}

	listCollections(): CollectionRow[] {
		const rows = this.db.prepare("SELECT * FROM collections ORDER BY slug").all() as Array<Record<string, unknown>>;
		return rows.map((row) => this.collectionFromRow(row));
	}

	getCollection(slug: string): CollectionRow | null {
		const row = this.db.prepare("SELECT * FROM collections WHERE slug = ?").get(slug) as Record<string, unknown> | undefined;
		return row ? this.collectionFromRow(row) : null;
	}

	createCollection(input: { slug: string; label: string; labelSingular?: string; description?: string }): CollectionRow {
		const timestamp = now();
		const id = crypto.randomUUID();
		this.db
			.prepare(
				`INSERT INTO collections (id, slug, label, label_singular, description, supports_json, has_seo, routable, title_field, date_field, created_at, updated_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			)
			.run(
				id,
				input.slug,
				input.label,
				input.labelSingular ?? input.label,
				input.description ?? null,
				JSON.stringify(["revisions"]),
				0,
				1,
				"title",
				"date",
				timestamp,
				timestamp,
			);
		const collection = this.getCollection(input.slug);
		if (!collection) throw new Error("Collection insert failed");
		return collection;
	}

	listFields(collectionSlug: string): FieldRow[] {
		const rows = this.db
			.prepare(
				`SELECT fields.* FROM fields JOIN collections ON collections.id = fields.collection_id
				 WHERE collections.slug = ? ORDER BY fields.sort_order, fields.slug`,
			)
			.all(collectionSlug) as Array<Record<string, unknown>>;
		return rows.map((row) => ({
			id: String(row.id),
			collectionId: String(row.collection_id),
			slug: String(row.slug),
			label: String(row.label),
			type: String(row.type),
			required: row.required === 1,
			sortOrder: Number(row.sort_order),
			createdAt: String(row.created_at),
		}));
	}

	createField(collectionSlug: string, input: { slug: string; label: string; type: string; required?: boolean }): FieldRow {
		const collection = this.getCollection(collectionSlug);
		if (!collection) throw new Error(`Unknown collection ${collectionSlug}`);
		const sortOrder = this.listFields(collectionSlug).length;
		this.db
			.prepare("INSERT INTO fields (id, collection_id, slug, label, type, required, sort_order, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
			.run(crypto.randomUUID(), collection.id, input.slug, input.label, input.type, input.required ? 1 : 0, sortOrder, now());
		return this.listFields(collectionSlug).find((field) => field.slug === input.slug)!;
	}

	private collectionFromRow(row: Record<string, unknown>): CollectionRow {
		return {
			id: String(row.id),
			slug: String(row.slug),
			label: String(row.label),
			labelSingular: String(row.label_singular),
			description: row.description === null ? undefined : String(row.description),
			supports: parseJson<string[]>(row.supports_json, []),
			hasSeo: row.has_seo === 1,
			urlPattern: row.url_pattern === null ? undefined : String(row.url_pattern),
			routable: row.routable === 1,
			titleField: row.title_field === null ? undefined : String(row.title_field),
			dateField: row.date_field === null ? undefined : String(row.date_field),
			hidden: row.hidden === 1,
			createdAt: String(row.created_at),
			updatedAt: String(row.updated_at),
		};
	}

	private contentFromRow(row: Record<string, unknown>): ContentRow {
		return {
			id: String(row.id),
			type: String(row.collection),
			slug: row.slug === null ? null : String(row.slug),
			status: String(row.status),
			locale: String(row.locale),
			translationGroup: row.translation_group === null ? null : String(row.translation_group),
			data: parseJson<Record<string, unknown>>(row.data_json, {}),
			authorId: row.author_id === null ? null : String(row.author_id),
			primaryBylineId: null,
			createdAt: String(row.created_at),
			updatedAt: String(row.updated_at),
			publishedAt: row.published_at === null ? null : String(row.published_at),
			scheduledAt: row.scheduled_at === null ? null : String(row.scheduled_at),
			liveRevisionId: row.live_revision_id === null ? null : String(row.live_revision_id),
			draftRevisionId: row.draft_revision_id === null ? null : String(row.draft_revision_id),
			deletedAt: row.deleted_at === null ? null : String(row.deleted_at),
			_rev: String(row.updated_at),
		};
	}

	listContent(collection: string): ContentRow[] {
		const rows = this.db
			.prepare("SELECT * FROM content WHERE collection = ? AND deleted_at IS NULL ORDER BY updated_at DESC")
			.all(collection) as Array<Record<string, unknown>>;
		return rows.map((row) => this.contentFromRow(row));
	}

	getContent(collection: string, id: string): ContentRow | null {
		const row = this.db.prepare("SELECT * FROM content WHERE collection = ? AND id = ?").get(collection, id) as
			| Record<string, unknown>
			| undefined;
		return row ? this.contentFromRow(row) : null;
	}

	findContentBySlug(collection: string, slug: string): ContentRow | null {
		const row = this.db.prepare("SELECT * FROM content WHERE collection = ? AND slug = ? AND deleted_at IS NULL").get(collection, slug) as
			| Record<string, unknown>
			| undefined;
		return row ? this.contentFromRow(row) : null;
	}

	createContent(collection: string, input: { slug?: string | null; data: Record<string, unknown>; status?: string; locale?: string }): ContentRow {
		const timestamp = now();
		const contentId = crypto.randomUUID();
		const revisionId = crypto.randomUUID();
		const status = input.status === "published" ? "published" : "draft";
		this.db.transaction(() => {
			this.db
				.prepare(
					`INSERT INTO content (id, collection, slug, status, locale, translation_group, data_json, author_id, created_at, updated_at, published_at, live_revision_id, draft_revision_id)
					 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				)
				.run(
					contentId,
					collection,
					input.slug ?? null,
					status,
					input.locale ?? "en",
					null,
					JSON.stringify(input.data),
					"dev-user",
					timestamp,
					timestamp,
					status === "published" ? timestamp : null,
					status === "published" ? revisionId : null,
					revisionId,
				);
			this.db
				.prepare("INSERT INTO revisions (id, content_id, collection, slug, data_json, author_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
				.run(revisionId, contentId, collection, input.slug ?? null, JSON.stringify(input.data), "dev-user", timestamp);
		});
		const item = this.getContent(collection, contentId);
		if (!item) throw new Error("Content insert failed");
		return item;
	}

	updateContent(collection: string, id: string, input: { data?: Record<string, unknown>; slug?: string | null; status?: string; skipRevision?: boolean }): ContentRow {
		const current = this.getContent(collection, id);
		if (!current) throw new Error(`Unknown content ${id}`);
		const timestamp = now();
		const data = input.data ?? current.data;
		const slug = input.slug === undefined ? current.slug : input.slug;
		let draftRevisionId = current.draftRevisionId;

		this.db.transaction(() => {
			if (!input.skipRevision) {
				draftRevisionId = crypto.randomUUID();
				this.db
					.prepare("INSERT INTO revisions (id, content_id, collection, slug, data_json, author_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
					.run(draftRevisionId, id, collection, slug, JSON.stringify(data), "dev-user", timestamp);
			}
			this.db
				.prepare("UPDATE content SET slug = ?, status = ?, data_json = ?, updated_at = ?, draft_revision_id = ? WHERE id = ?")
				.run(slug, input.status ?? current.status, JSON.stringify(data), timestamp, draftRevisionId, id);
		});

		const item = this.getContent(collection, id);
		if (!item) throw new Error("Content update failed");
		return item;
	}

	publishContent(collection: string, id: string): ContentRow {
		const current = this.getContent(collection, id);
		if (!current?.draftRevisionId) throw new Error(`No draft revision for ${id}`);
		const timestamp = now();
		this.db
			.prepare("UPDATE content SET live_revision_id = draft_revision_id, status = 'published', published_at = COALESCE(published_at, ?), updated_at = ? WHERE id = ?")
			.run(timestamp, timestamp, id);
		const item = this.getContent(collection, id);
		if (!item) throw new Error("Content publish failed");
		return item;
	}

	unpublishContent(collection: string, id: string): ContentRow {
		const timestamp = now();
		this.db.prepare("UPDATE content SET live_revision_id = NULL, status = 'draft', updated_at = ? WHERE id = ? AND collection = ?").run(timestamp, id, collection);
		const item = this.getContent(collection, id);
		if (!item) throw new Error(`Unknown content ${id}`);
		return item;
	}

	getRevisionData(revisionId: string | null): { slug: string | null; data: Record<string, unknown> } | null {
		if (!revisionId) return null;
		const row = this.db.prepare("SELECT slug, data_json FROM revisions WHERE id = ?").get(revisionId) as
			| Record<string, unknown>
			| undefined;
		if (!row) return null;
		return { slug: row.slug === null ? null : String(row.slug), data: parseJson(row.data_json, {}) };
	}

	hugoSourcePaths(): Set<string> {
		const rows = this.db.prepare("SELECT path FROM hugo_sources").all() as { path: string }[];
		return new Set(rows.map((row) => row.path));
	}

	recordHugoSource(item: ContentRow, path: string, markdown: string): void {
		this.db.prepare("INSERT INTO hugo_sources (content_id, path, markdown, revision_id) VALUES (?, ?, ?, ?)")
			.run(item.id, path, markdown, item.liveRevisionId);
	}

	hugoSource(item: ContentRow): { path: string; markdown?: string } | undefined {
		const source = this.db.prepare("SELECT * FROM hugo_sources WHERE content_id = ?").get(item.id) as
			| { path: string; markdown: string; revision_id: string }
			| undefined;
		if (!source) return undefined;

		const original = this.getRevisionData(source.revision_id);
		const unchanged = JSON.stringify(original?.data) === JSON.stringify(item.data);
		return { path: source.path, markdown: unchanged ? source.markdown : undefined };
	}

	publishedContent(): ContentRow[] {
		const rows = this.db.prepare("SELECT * FROM content WHERE deleted_at IS NULL AND live_revision_id IS NOT NULL").all() as Array<Record<string, unknown>>;
		return rows.map((row) => {
			const item = this.contentFromRow(row);
			const live = this.getRevisionData(item.liveRevisionId);
			if (live) {
				item.slug = live.slug;
				item.data = live.data;
			}
			return item;
		});
	}

	createMedia(input: { filename: string; mimeType: string; data: Uint8Array; authorId?: string | null }): MediaRow {
		const id = crypto.randomUUID();
		const timestamp = now();
		const safeFilename = input.filename.replaceAll("\\", "_").replaceAll("/", "_") || "file";
		const storageKey = `${id}-${safeFilename}`;
		this.db
			.prepare("INSERT INTO media (id, filename, mime_type, storage_key, size, data, author_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
			.run(id, safeFilename, input.mimeType || "application/octet-stream", storageKey, input.data.byteLength, input.data, input.authorId ?? "dev-user", timestamp);
		const item = this.getMedia(id);
		if (!item) throw new Error("Media insert failed");
		return item;
	}

	getMedia(id: string): MediaRow | null {
		const row = this.db.prepare("SELECT * FROM media WHERE id = ?").get(id) as Record<string, unknown> | undefined;
		if (!row) return null;
		const data = row.data instanceof Uint8Array ? row.data : new Uint8Array(row.data as ArrayBuffer);
		return {
			id: String(row.id),
			filename: String(row.filename),
			mimeType: String(row.mime_type),
			storageKey: String(row.storage_key),
			size: Number(row.size),
			data,
			authorId: row.author_id === null ? null : String(row.author_id),
			createdAt: String(row.created_at),
		};
	}

	listMedia(): MediaRow[] {
		const rows = this.db.prepare("SELECT id FROM media ORDER BY created_at DESC").all() as Array<Record<string, unknown>>;
		return rows.map((row) => this.getMedia(String(row.id))!).filter(Boolean);
	}

	mediaForContent(item: ContentRow): Array<{ filename: string; content: string; encoding: "base64"; field: string }> {
		const resources: Array<{ filename: string; content: string; encoding: "base64"; field: string }> = [];
		for (const field of this.listFields(item.type)) {
			if (field.type !== "file" && field.type !== "image") continue;
			const value = item.data[field.slug];
			const mediaId = typeof value === "string" ? value : typeof value === "object" && value !== null && "id" in value ? String((value as { id: unknown }).id) : null;
			if (!mediaId) continue;
			const media = this.getMedia(mediaId);
			if (!media) continue;
			resources.push({
				filename: media.filename,
				content: Buffer.from(media.data).toString("base64"),
				encoding: "base64",
				field: field.slug,
			});
		}
		return resources;
	}

	counts(): { content: number; media: number } {
		const content = this.db.prepare("SELECT COUNT(*) AS count FROM content WHERE deleted_at IS NULL").get() as { count: number };
		const media = this.db.prepare("SELECT COUNT(*) AS count FROM media").get() as { count: number };
		return { content: Number(content.count), media: Number(media.count) };
	}
}
