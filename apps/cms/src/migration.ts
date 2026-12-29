import { materializeHugo } from "@cms-for-hugo/hugo";
import type { SqlDatabase } from "./store.js";

interface OldPage {
	id: string;
	collection: string;
	draft_revision_id: string;
	live_revision_id: string | null;
	path: string | null;
	markdown: string | null;
	revision_id: string | null;
}

interface OldRevision {
	id: string;
	slug: string | null;
	data_json: string;
	created_at: string;
}

function convert(db: SqlDatabase, page: OldPage, revision: OldRevision) {
	const data = JSON.parse(revision.data_json);
	const fields = db.prepare(`SELECT fields.slug FROM fields JOIN collections ON collections.id = fields.collection_id
		WHERE collections.slug = ? AND fields.type IN ('file', 'image')`).all(page.collection) as { slug: string }[];
	const attachments: string[] = [];
	const resources = [];
	for (const { slug } of fields) {
		const id = data[slug]?.id ?? data[slug];
		if (typeof id !== "string") continue;
		const media = db.prepare("SELECT filename FROM uploads WHERE id = ?").get(id) as { filename: string } | undefined;
		if (!media) continue;
		attachments.push(id);
		resources.push({ filename: media.filename, content: "" });
	}

	const files = materializeHugo([{
		id: page.id, status: "published", collection: page.collection, slug: revision.slug,
		data, resources, source: page.path ? { path: page.path } : undefined,
	}], { collections: [{ collection: page.collection, resourceFields: fields.map((field) => field.slug) }] });
	const file = files.find((file) => file.path.endsWith(".md"))!;
	const source = page.revision_id === revision.id ? page.markdown : file.content;
	return { source, path: file.path, attachments };
}

function migratePage(db: SqlDatabase, page: OldPage) {
	const versions = db.prepare("SELECT * FROM revisions WHERE content_id = ?").all(page.id) as OldRevision[];
	const current = versions.find((version) => version.id === (page.live_revision_id ?? page.draft_revision_id))!;
	const { path } = convert(db, page, current);
	db.prepare("INSERT INTO pages VALUES (?, ?, ?, ?)").run(page.id, path, page.draft_revision_id, page.live_revision_id);

	for (const revision of versions) {
		const { source, attachments } = convert(db, page, revision);
		db.prepare("INSERT INTO versions VALUES (?, ?, ?, ?, ?)")
			.run(revision.id, page.id, source, JSON.stringify(attachments), revision.created_at);
	}
}

export function migratePages(db: SqlDatabase) {
	db.exec("CREATE TABLE IF NOT EXISTS migrations (name TEXT PRIMARY KEY)");
	if (db.prepare("SELECT name FROM migrations WHERE name = 'markdown'").get()) return;

	db.transaction(() => {
		if (db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'content'").get()) {
			db.exec("INSERT INTO uploads SELECT id, filename, data FROM media");
			const hasSources = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'hugo_sources'").get();
			const query = hasSources
				? `SELECT content.*, hugo_sources.path, hugo_sources.markdown, hugo_sources.revision_id
					FROM content LEFT JOIN hugo_sources ON content.id = hugo_sources.content_id WHERE deleted_at IS NULL`
				: "SELECT *, NULL AS path, NULL AS markdown, NULL AS revision_id FROM content WHERE deleted_at IS NULL";
			const pages = db.prepare(query).all() as OldPage[];
			for (const page of pages) migratePage(db, page);
		}
		db.exec("INSERT INTO migrations VALUES ('markdown')");
	});
}
