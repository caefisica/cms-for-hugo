import { File, OpenFile, WASI } from "@bjorn3/browser_wasi_shim";
import module from "../../cloudflare/dist/markdown.wasm";
import type { CmsRuntime } from "./api.js";
import { markdownBody, metadata } from "./metadata.js";

function render(body: string) {
	const input = new TextEncoder().encode(body);
	if (input.byteLength > 1024 * 1024) throw new Error("Preview exceeds 1 MiB");

	const output = new File([]);
	const streams = [new File(input), output, new File([])].map((file) => new OpenFile(file));
	const wasi = new WASI(["markdown"], [], streams, { debug: false });
	const instance = new WebAssembly.Instance(module, { wasi_snapshot_preview1: wasi.wasiImport });
	const result = wasi.start(instance as Parameters<WASI["start"]>[0]);
	if (result !== 0) throw new Error("Markdown rendering failed");
	return new TextDecoder().decode(output.data);
}

const images = new Map([
	["jpg", "image/jpeg"],
	["jpeg", "image/jpeg"],
	["png", "image/png"],
	["webp", "image/webp"],
	["gif", "image/gif"],
]);

export const workerPreview: NonNullable<CmsRuntime["preview"]> = async (path, source, files) => {
	const title = metadata(source).title ?? path;
	const html = '<h1 id="preview-title"></h1>' + render(markdownBody(source));
	const page = new HTMLRewriter()
		.on("#preview-title", {
			element(element) {
				element.removeAttribute("id");
				element.setInnerContent(title);
			},
		})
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
	return { markdown: await page.text() };
};
