import { gitBlobSha, validName, validPagePath } from "./export-plan.js";
import { pageFolder } from "./page-files.js";
import type { CmsStore } from "./store.js";

/** The revision that a page shows on the site from now on. Null takes the page off the site. */
export interface LiveChange {
	page: string;
	live: string | null;
}

/** An upload stays in the store until it is sent, since a few of them would fill a Worker's memory. */
export type FileContent = { text: string } | { upload: string } | { sha: string };

export interface FileChange {
	path: string;
	/** Null deletes the file. */
	content: FileContent | null;
}

/** The files that change on the site, compared with the commit that the store is synced to. */
export function publicationPlan(store: CmsStore, changes: LiveChange[]): FileChange[] {
	const siteFiles = new Map(store.gitFiles().map(({ path, sha }) => [path, sha]));
	const files = new Map<string, FileContent | null>();
	const removed = new Map<string, string>();

	for (const change of changes) {
		const page = store.page(change.page)!;
		if (!validPagePath(page.path)) throw new Error("Invalid page path " + page.path);
		const before = page.live ? store.version(page.id, page.live)! : undefined;
		const after = change.live ? store.version(page.id, change.live)! : undefined;

		if (!after && before) files.set(page.path, null);
		if (after && after.source !== before?.source) files.set(page.path, { text: after.source });

		const folder = pageFolder(page.path);
		for (const id of after?.attachments ?? []) {
			const path = uploadPath(store, folder, id);
			if (before?.attachments.includes(id) && siteFiles.has(path)) continue;
			const planned = files.get(path);
			if (planned && "upload" in planned && planned.upload !== id)
				throw new Error("Two pages publish different files as " + path);
			files.set(path, { upload: id });
		}
		for (const id of before?.attachments ?? []) {
			if (!after?.attachments.includes(id)) removed.set(uploadPath(store, folder, id), id);
		}
	}

	const used = publishedUploads(store, changes);
	for (const [path, id] of removed) {
		if (used.has(path) || !siteFiles.has(path)) continue;
		// Someone may have replaced the file in Git. That version is not the CMS's to delete.
		const upload = new Uint8Array(store.resource(id)!.data);
		if (siteFiles.get(path) === gitBlobSha(upload)) files.set(path, null);
	}
	return [...files].map(([path, content]) => ({ path, content }));
}

function uploadPath(store: CmsStore, folder: string, id: string) {
	const filename = store.filename(id);
	if (!filename || !validName(filename)) throw new Error("Invalid page resource");
	return folder + filename;
}

/** The paths of every upload that a published page uses once the changes are made. */
function publishedUploads(store: CmsStore, changes: LiveChange[]) {
	const next = new Map(changes.map(({ page, live }) => [page, live]));
	const paths = new Set<string>();
	for (const page of store.list()) {
		const live = next.has(page.id) ? next.get(page.id) : page.live;
		if (!live) continue;
		const folder = pageFolder(page.path);
		for (const id of store.version(page.id, live)!.attachments) paths.add(uploadPath(store, folder, id));
	}
	return paths;
}
