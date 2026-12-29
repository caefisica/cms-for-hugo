import { createHash } from "node:crypto";
import { Hono } from "hono";
import type { OutputFile } from "@cms-for-hugo/hugo";
import { ExternalEditConflict } from "./export-plan.js";
import type { GitHubPublishOptions, GitHubPublishResult } from "./github.js";
import type { ImportedHugoEntry } from "./importer.js";
import { CmsStore, type CollectionRow, type ContentRow, type FieldRow, type MediaRow } from "./store.js";

export interface GitHubTargetRequest {
	repo?: string;
	branch?: string;
	baseBranch?: string;
}

export interface CmsRuntime {
	assertPublishReady?(): void | Promise<void>;
	exportPublished(store: CmsStore): Array<Pick<OutputFile, "path">> | Promise<Array<Pick<OutputFile, "path">>>;
	importHugo(store: CmsStore): ImportedHugoEntry[] | Promise<ImportedHugoEntry[]>;
	publishGitHub(store: CmsStore, input: GitHubTargetRequest): GitHubPublishResult | Promise<GitHubPublishResult>;
	githubTarget(): { repo?: string; branch?: string };
}

export class RuntimeUnavailableError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "RuntimeUnavailableError";
	}
}

export type { GitHubPublishOptions, GitHubPublishResult, ImportedHugoEntry };

function data(value: unknown, status = 200): Response {
	return Response.json({ data: value }, { status });
}

function apiError(code: string, message: string, status: number, details?: unknown): Response {
	return Response.json({ error: { code, message, details } }, { status });
}

function collectionResponse(collection: CollectionRow): Record<string, unknown> {
	return {
		id: collection.id,
		slug: collection.slug,
		label: collection.label,
		labelSingular: collection.labelSingular,
		description: collection.description,
		supports: collection.supports,
		source: "database",
		urlPattern: collection.urlPattern,
		routable: collection.routable,
		dateField: collection.dateField ?? null,
		hasSeo: collection.hasSeo,
		hidden: collection.hidden,
		commentsEnabled: false,
		commentsModeration: "none",
		commentsClosedAfterDays: 0,
		commentsAutoApproveUsers: false,
		editLocking: false,
		createdAt: collection.createdAt,
		updatedAt: collection.updatedAt,
	};
}

function fieldResponse(field: FieldRow): Record<string, unknown> {
	return {
		id: field.id,
		collectionId: field.collectionId,
		slug: field.slug,
		label: field.label,
		type: field.type,
		columnType: "json",
		required: field.required,
		unique: false,
		searchable: field.type === "string" || field.type === "text",
		indexed: false,
		validation: {},
		blockTypes: field.type === "portableText" ? [] : undefined,
		sortOrder: field.sortOrder,
		createdAt: field.createdAt,
	};
}

function contentResponse(item: ContentRow): Record<string, unknown> {
	return {
		id: item.id,
		type: item.type,
		slug: item.slug,
		status: item.status,
		locale: item.locale,
		translationGroup: item.translationGroup,
		data: item.data,
		authorId: item.authorId,
		primaryBylineId: item.primaryBylineId,
		byline: null,
		bylines: [],
		createdAt: item.createdAt,
		updatedAt: item.updatedAt,
		publishedAt: item.publishedAt,
		scheduledAt: item.scheduledAt,
		liveRevisionId: item.liveRevisionId,
		draftRevisionId: item.draftRevisionId,
		_rev: item._rev,
	};
}

function mediaResponse(media: MediaRow): Record<string, unknown> {
	return {
		id: media.id,
		filename: media.filename,
		mimeType: media.mimeType,
		url: `/_emdash/api/media/file/${encodeURIComponent(media.storageKey)}`,
		storageKey: media.storageKey,
		contentHash: null,
		size: media.size,
		createdAt: media.createdAt,
		status: "ready",
		authorId: media.authorId,
		folderId: null,
	};
}

function manifest(store: CmsStore): Record<string, unknown> {
	const collections: Record<string, unknown> = {};
	for (const collection of store.listCollections()) {
		const fields: Record<string, unknown> = {};
		for (const field of store.listFields(collection.slug)) {
			fields[field.slug] = {
				id: field.id,
				kind: field.type,
				type: field.type,
				label: field.label,
				required: field.required,
				blockTypes: field.type === "portableText" ? [] : undefined,
			};
		}
		collections[collection.slug] = {
			label: collection.label,
			labelSingular: collection.labelSingular,
			description: collection.description,
			supports: collection.supports,
			hasSeo: collection.hasSeo,
			urlPattern: collection.urlPattern,
			routable: collection.routable,
			titleField: collection.titleField,
			dateField: collection.dateField,
			hidden: collection.hidden,
			fields,
		};
	}
	const serialized = JSON.stringify(collections);
	return {
		version: "0.1.0",
		siteTitle: "CMS for Hugo",
		timezone: "UTC",
		hash: createHash("sha256").update(serialized).digest("hex").slice(0, 16),
		collections,
		plugins: {},
		authMode: "dev",
		signupEnabled: false,
		basePath: "",
		coEditing: false,
		notFoundLog: false,
		taxonomies: [],
		marketplace: false,
	};
}

function requireRecord(value: unknown): Record<string, unknown> {
	if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("Expected a JSON object");
	return value as Record<string, unknown>;
}

export function createCmsApi(store: CmsStore, runtime: CmsRuntime): Hono {
	const app = new Hono();
	const api = new Hono();

	api.get("/health", (c) => data({ ok: true }));
	api.get("/auth/mode", (c) => data({ authMode: "dev", signupEnabled: false, providers: [] }));
	api.get("/auth/me", (c) =>
		data({ id: "dev-user", email: "editor@localhost", name: "Local editor", role: 50, isFirstLogin: false }),
	);
	api.post("/auth/logout", (c) => data({ ok: true }));
	api.get("/setup/status", (c) => data({ needsSetup: false }));
	api.get("/manifest", (c) => data(manifest(store)));
	api.get("/settings", (c) =>
		data({ title: "CMS for Hugo", postsPerPage: 10, dateFormat: "yyyy-MM-dd", timezone: "UTC" }),
	);
	api.get("/settings/domain", (c) => data({ configuredUrl: null, siteOrigin: null }));

	api.get("/dashboard", (c) => {
		const collections = store.listCollections().map((collection) => {
			const items = store.listContent(collection.slug);
			return {
				slug: collection.slug,
				label: collection.label,
				total: items.length,
				published: items.filter((item) => item.liveRevisionId).length,
				draft: items.filter((item) => !item.liveRevisionId).length,
				scheduled: 0,
			};
		});
		const recentItems = store
			.listCollections()
			.flatMap((collection) =>
				store.listContent(collection.slug).map((item) => ({
					id: item.id,
					collection: collection.slug,
					collectionLabel: collection.label,
					title: typeof item.data.title === "string" ? item.data.title : item.slug ?? item.id,
					slug: item.slug,
					status: item.status,
					updatedAt: item.updatedAt,
					authorId: item.authorId,
				})),
			)
			.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
			.slice(0, 8);
		return data({ collections, mediaCount: store.counts().media, userCount: 1, recentItems });
	});

	api.get("/schema/collections", (c) => data({ items: store.listCollections().map(collectionResponse) }));
	api.post("/schema/collections", async (c) => {
		const input = requireRecord(await c.req.json());
		if (typeof input.slug !== "string" || typeof input.label !== "string") return apiError("VALIDATION", "slug and label are required", 400);
		const collection = store.createCollection({
			slug: input.slug,
			label: input.label,
			labelSingular: typeof input.labelSingular === "string" ? input.labelSingular : undefined,
			description: typeof input.description === "string" ? input.description : undefined,
		});
		return data({ item: collectionResponse(collection) }, 201);
	});
	api.get("/schema/collections/:slug", (c) => {
		const collection = store.getCollection(c.req.param("slug"));
		if (!collection) return apiError("NOT_FOUND", "Collection not found", 404);
		return data({ item: { ...collectionResponse(collection), fields: store.listFields(collection.slug).map(fieldResponse) } });
	});
	api.get("/schema/collections/:slug/fields", (c) => data({ items: store.listFields(c.req.param("slug")).map(fieldResponse) }));
	api.post("/schema/collections/:slug/fields", async (c) => {
		const input = requireRecord(await c.req.json());
		if (typeof input.slug !== "string" || typeof input.label !== "string" || typeof input.type !== "string") {
			return apiError("VALIDATION", "slug, label and type are required", 400);
		}
		const field = store.createField(c.req.param("slug"), {
			slug: input.slug,
			label: input.label,
			type: input.type,
			required: input.required === true,
		});
		return data({ item: fieldResponse(field) }, 201);
	});

	api.get("/content/:collection", (c) => {
		const collection = c.req.param("collection");
		let items = store.listContent(collection);
		const status = c.req.query("status");
		if (status === "published") items = items.filter((item) => item.liveRevisionId !== null);
		else if (status === "draft") items = items.filter((item) => item.liveRevisionId === null);
		return data({ items: items.map(contentResponse), total: items.length });
	});
	api.post("/content/:collection", async (c) => {
		const input = requireRecord(await c.req.json());
		const item = store.createContent(c.req.param("collection"), {
			slug: typeof input.slug === "string" ? input.slug : null,
			data: requireRecord(input.data),
			status: typeof input.status === "string" ? input.status : undefined,
			locale: typeof input.locale === "string" ? input.locale : undefined,
		});
		return data({ item: contentResponse(item), _rev: item._rev }, 201);
	});
	api.get("/content/:collection/authors", (c) => data({ items: [{ id: "dev-user", name: "Local editor", avatarUrl: null }] }));
	api.get("/content/:collection/trash", (c) => data({ items: [], total: 0 }));

	api.get("/content/:collection/:id", (c) => {
		const item = store.getContent(c.req.param("collection"), c.req.param("id"));
		if (!item) return apiError("NOT_FOUND", "Content not found", 404);
		return data({ item: contentResponse(item), _rev: item._rev });
	});
	api.put("/content/:collection/:id", async (c) => {
		const input = requireRecord(await c.req.json());
		const item = store.updateContent(c.req.param("collection"), c.req.param("id"), {
			data: input.data === undefined ? undefined : requireRecord(input.data),
			slug: input.slug === undefined ? undefined : typeof input.slug === "string" ? input.slug : null,
			status: typeof input.status === "string" ? input.status : undefined,
			skipRevision: input.skipRevision === true,
		});
		return data({ item: contentResponse(item), _rev: item._rev });
	});

	api.post("/content/:collection/:id/publish", async (c) => {
		try {
			await runtime.assertPublishReady?.();
			const item = store.publishContent(c.req.param("collection"), c.req.param("id"));
			await runtime.exportPublished(store);
			return data({ item: contentResponse(item), _rev: item._rev });
		} catch (error) {
			if (error instanceof ExternalEditConflict) {
				return apiError("EXTERNAL_EDIT_CONFLICT", error.message, 409, { modified: error.modified, missing: error.missing });
			}
			if (error instanceof RuntimeUnavailableError) return apiError("NOT_CONFIGURED", error.message, 501);
			throw error;
		}
	});
	api.post("/content/:collection/:id/unpublish", async (c) => {
		try {
			await runtime.assertPublishReady?.();
			const item = store.unpublishContent(c.req.param("collection"), c.req.param("id"));
			await runtime.exportPublished(store);
			return data({ item: contentResponse(item), _rev: item._rev });
		} catch (error) {
			if (error instanceof ExternalEditConflict) {
				return apiError("EXTERNAL_EDIT_CONFLICT", error.message, 409, { modified: error.modified, missing: error.missing });
			}
			if (error instanceof RuntimeUnavailableError) return apiError("NOT_CONFIGURED", error.message, 501);
			throw error;
		}
	});

	api.post("/content/:collection/:id/preview-url", (c) => apiError("NOT_CONFIGURED", "Preview is not configured", 500));

	api.get("/content/:collection/:id/revisions", (c) => data({ items: [], total: 0 }));
	api.get("/content/:collection/:id/revisions/editors", (c) => data({ items: [] }));
	api.get("/content/:collection/:id/translations", (c) =>
		data({ translationGroup: c.req.param("id"), translations: [] }),
	);
	api.get("/content/:collection/:id/compare", (c) => data({ hasChanges: false, live: null, draft: null }));

	api.post("/media/upload-url", (c) => apiError("NOT_IMPLEMENTED", "Signed uploads are not configured", 501));
	api.get("/media/file/:key", (c) => {
		const key = decodeURIComponent(c.req.param("key"));
		const media = store.listMedia().find((item) => item.storageKey === key);
		if (!media) return apiError("NOT_FOUND", "Media not found", 404);
		const body = media.data.buffer.slice(media.data.byteOffset, media.data.byteOffset + media.data.byteLength) as ArrayBuffer;
		return new Response(body, { headers: { "content-type": media.mimeType, "content-length": String(media.size) } });
	});

	api.get("/media", (c) => {
		const items = store.listMedia().map(mediaResponse);
		return data({ items, total: items.length, totalCount: items.length });
	});
	api.post("/media", async (c) => {
		const form = await c.req.formData();
		const file = form.get("file");
		if (!(file instanceof File)) return apiError("VALIDATION", "file is required", 400);
		const media = store.createMedia({
			filename: file.name,
			mimeType: file.type || "application/octet-stream",
			data: new Uint8Array(await file.arrayBuffer()),
		});
		return data({ item: mediaResponse(media) }, 201);
	});

	api.get("/media/folders", (c) => data({ items: [] }));
	api.get("/media/:id", (c) => {
		const media = store.getMedia(c.req.param("id"));
		if (!media) return apiError("NOT_FOUND", "Media not found", 404);
		return data({ item: mediaResponse(media) });
	});

	api.get("/admin/comments/counts", (c) => data({ pending: 0, approved: 0, spam: 0, trash: 0 }));
	api.get("/admin/core-update", (c) => data({ current: "dev", latest: null, updateAvailable: false, checkedAt: null }));
	api.get("/admin/transfer/capabilities", (c) =>
		data({
			formatVersions: ["1"],
			features: [],
			optionalFeatures: [],
			limits: {
				manifestBytes: 8 * 1024 * 1024,
				recordLineBytes: 1_900_000,
				chunkBytes: 4 * 1024 * 1024,
				chunkRecords: 1000,
				totalRecords: 5_000_000,
				totalFiles: 1_000_000,
				indexChunks: 1000,
				jsonDepth: 64,
				maxBlobBytes: 50 * 1024 * 1024,
			},
			portableDomain: { empty: false, blockers: [], seededScaffold: [] },
		}),
	);

	api.get("/menus", (c) => data([]));
	api.get("/taxonomies", (c) => data({ items: [] }));
	api.get("/sections", (c) => data({ items: [] }));
	api.get("/search", (c) => data({ items: [] }));
	api.get("/calendar", (c) => data({ items: [] }));

	api.post("/hugo/import", async (c) => {
		try {
			const imported = await runtime.importHugo(store);
			const files = await runtime.exportPublished(store);
			return data({ imported, files: files.map((file) => file.path), count: imported.length });
		} catch (error) {
			if (error instanceof ExternalEditConflict) {
				return apiError("EXTERNAL_EDIT_CONFLICT", error.message, 409, { modified: error.modified, missing: error.missing });
			}
			if (error instanceof RuntimeUnavailableError) return apiError("NOT_IMPLEMENTED", error.message, 501);
			throw error;
		}
	});

	api.post("/hugo/export", async (c) => {
		try {
			const files = await runtime.exportPublished(store);
			return data({ files: files.map((file) => file.path), count: files.length });
		} catch (error) {
			if (error instanceof ExternalEditConflict) {
				return apiError("EXTERNAL_EDIT_CONFLICT", error.message, 409, { modified: error.modified, missing: error.missing });
			}
			if (error instanceof RuntimeUnavailableError) return apiError("NOT_CONFIGURED", error.message, 501);
			throw error;
		}
	});

	api.post("/hugo/publish/github", async (c) => {
		const input = await c.req.json().catch(() => ({}));
		const target = runtime.githubTarget();
		const repo = typeof input.repo === "string" ? input.repo : target.repo;
		const branch = typeof input.branch === "string" ? input.branch : target.branch;
		if (!repo || !branch) return apiError("VALIDATION", "repo and branch are required", 400);

		try {
			return data(await runtime.publishGitHub(store, { repo, branch }));
		} catch (error) {
			if (error instanceof ExternalEditConflict) {
				return apiError("EXTERNAL_EDIT_CONFLICT", error.message, 409, { modified: error.modified, missing: error.missing });
			}
			if (error instanceof RuntimeUnavailableError) return apiError("NOT_CONFIGURED", error.message, 501);
			throw error;
		}
	});

	app.route("/_emdash/api", api);

	app.onError((error, c) => {
		console.error(error);
		return c.json({ error: { code: "INTERNAL", message: error.message } }, 500);
	});
	return app;
}
