import { gunzipSync } from "node:zlib";
import { catalog } from "../../cloudflare/dist/catalog.js";
import { File, OpenFile, WASI } from "@bjorn3/browser_wasi_shim";
import module from "../../cloudflare/dist/markdown.wasm";
import type { CmsRuntime } from "./api.js";
import { markdownBody, parameters } from "./metadata.js";

let theme: object | undefined;

function themeIndex() {
	if (!catalog) return {};
	if (!theme) {
		const bytes = gunzipSync(Buffer.from(catalog.theme, "base64"), { maxOutputLength: 12 * 1024 * 1024 });
		theme = JSON.parse(bytes.toString("utf8"));
	}
	return theme;
}

function render(path: string, source: string) {
	if (Buffer.byteLength(source) > 1024 * 1024) throw new Error("Preview exceeds 1 MiB");
	const draft = { path, params: parameters(source) };
	const message = JSON.stringify({ ...themeIndex(), draft, body: markdownBody(source) });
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

export const workerPreview: NonNullable<CmsRuntime["preview"]> = async (path, source, files) => {
	const { html, themed, reason } = render(path, source);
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
};
