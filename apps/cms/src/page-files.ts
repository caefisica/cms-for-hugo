import type { CmsStore, Page } from "./store.js";

/** Leaves room for the other columns in a Durable Object row, which holds at most 8 MB. */
export const MAX_UPLOAD_BYTES = 7_500_000;

/** Also matches a translation, such as index.fr.md. */
const INDEX_PAGE = /\/_?index(\.[\w-]+)?\.(md|markdown)$/;

export function pageFolder(path: string) {
	return path.slice(0, path.lastIndexOf("/") + 1);
}

/** The folders that have an index page, which owns the files in them. */
export function bundleFolders(pages: string[]) {
	return new Set(pages.filter((path) => INDEX_PAGE.test(path)).map(pageFolder));
}

/** Hugo gives a file to the closest folder above it that has an index page. */
export function ownerFolder(file: string, bundles: Set<string>) {
	let folder = pageFolder(file);
	while (folder && !bundles.has(folder)) folder = pageFolder(folder.slice(0, -1));
	return folder;
}

/** The files in Git that belong to the page's folder, without the ones the CMS published for this page. */
export function siteFiles(store: CmsStore, page: Page) {
	const folder = pageFolder(page.path);
	const bundles = bundleFolders(store.list().map(({ path }) => path)).add(folder);

	const published = page.live ? store.version(page.id, page.live)!.attachments : [];
	const managed = new Set(published.map((id) => folder + store.filename(id)!));

	return store
		.gitFiles()
		.map(({ path }) => path)
		.filter((path) => path.startsWith(folder) && ownerFolder(path, bundles) === folder && !managed.has(path))
		.map((path) => path.slice(folder.length));
}

/** Explain why these uploads cannot be saved with the page. */
export function attachmentProblem(store: CmsStore, page: Page, ids: string[]) {
	const uploads = new Map<string, string>();
	for (const id of ids) {
		const filename = store.filename(id);
		if (!filename) return { code: "FILE_MISSING", message: "An attached file is missing. Upload it again." };
		if (uploads.has(filename)) {
			const message = `This page has two files named ${filename}. Remove one.`;
			return { code: "FILE_REPEATED", message, details: { filename } };
		}
		uploads.set(filename, id);
	}
	if (!uploads.size) return;

	const folder = pageFolder(page.path);
	for (const other of store.list()) {
		if (other.id === page.id || pageFolder(other.path) !== folder) continue;
		for (const revision of new Set([other.draft, other.live])) {
			if (!revision) continue;
			for (const id of store.version(other.id, revision)!.attachments) {
				const filename = store.filename(id)!;
				if (!uploads.has(filename) || uploads.get(filename) === id) continue;
				const message = `${other.path} already has another file named ${filename}. Rename yours and upload it again.`;
				return { code: "FILENAME_TAKEN", message, details: { path: other.path, filename } };
			}
		}
	}
}
