import { gunzipSync } from "node:zlib";
import { catalog } from "../../cloudflare/dist/catalog.js";
import { File, OpenFile, WASI } from "@bjorn3/browser_wasi_shim";
import module from "../../cloudflare/dist/markdown.wasm";
import type { CmsRuntime } from "./api.js";
import type { CmsStore } from "./store.js";
import { markdownBody, parameters } from "./metadata.js";

interface Theme {
	pages: { path: string; params: Record<string, unknown> }[];
}

let theme: Theme | undefined;
const snapshots = new WeakMap<CmsStore, { sha: string; theme: Theme }>();

function themeIndex(store?: CmsStore) {
	if (!catalog) return {};
	if (!theme) {
		const bytes = gunzipSync(Buffer.from(catalog.theme, "base64"), { maxOutputLength: 12 * 1024 * 1024 });
		theme = JSON.parse(bytes.toString("utf8")) as Theme;
	}
	if (!store) return theme;
	const sha = store.gitRevision();
	if (!sha) return theme;
	const cached = snapshots.get(store);
	if (cached?.sha === sha) return cached.theme;
	const updates = store.gitPages();
	if (!updates.length) return theme;
	const pages = new Map(theme.pages.map((page) => [page.path, page]));
	for (const { path, params } of updates) {
		if (params === null) pages.delete(path);
		else pages.set(path, { ...pages.get(path), path, params: JSON.parse(params) });
	}
	const updated = { ...theme, pages: [...pages.values()] };
	snapshots.set(store, { sha, theme: updated });
	return updated;
}

function render(path: string, source: string, store?: CmsStore) {
	if (Buffer.byteLength(source) > 1024 * 1024) throw new Error("Preview exceeds 1 MiB");
	const draft = { path, params: parameters(source) };
	const message = JSON.stringify({ ...themeIndex(store), draft, body: markdownBody(source) });
	const input = new TextEncoder().encode(message);

	const output = new File([]);
	const streams = [new File(input), output, new File([])].map((file) => new OpenFile(file));
	const wasi = new WASI(["markdown"], [], streams, { debug: false });
	const instance = new WebAssembly.Instance(module, { wasi_snapshot_preview1: wasi.wasiImport });
	const result = wasi.start(instance as Parameters<WASI["start"]>[0]);
	if (result !== 0) throw new Error("Markdown rendering failed");
	return JSON.parse(new TextDecoder().decode(output.data)) as { html: string; themed: boolean; reason?: string };
}

const images = new Map([
	["jpg", "image/jpeg"],
	["jpeg", "image/jpeg"],
	["png", "image/png"],
	["webp", "image/webp"],
	["gif", "image/gif"],
]);

export async function workerPreview(
	path: string,
	source: string,
	files: Parameters<NonNullable<CmsRuntime["preview"]>>[2],
	store?: CmsStore,
) {
	const { html, themed, reason } = render(path, source, store);
	const page = new HTMLRewriter()
		.on("img", {
			element(element) {
				const src = element.getAttribute("src");
				const file = files.find(({ filename }) => encodeURIComponent(filename) === src || filename === src);
				const mime = images.get(file?.filename.split(".").pop()?.toLowerCase() ?? "");
				if (!file || !mime) return;
				const data = Buffer.from(new Uint8Array(file.data)).toString("base64");
				element.setAttribute("src", "data:" + mime + ";base64," + data);
			},
		})
		.transform(new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } }));
	return { html: await page.text(), themed, reason };
}
