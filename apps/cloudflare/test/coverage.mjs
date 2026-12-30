import { gunzipSync } from "node:zlib";
import { unstable_dev } from "wrangler";
import { catalog } from "../dist/catalog.js";

if (!catalog) throw new Error("Build the Worker with HUGO_SITE_DIR set first.");
const pages = JSON.parse(gunzipSync(Buffer.from(catalog.data, "base64")).toString());
const worker = await unstable_dev("preview-worker.ts", {
	local: true,
	port: 0,
	compatibilityDate: "2026-12-16",
	compatibilityFlags: ["nodejs_compat"],
	logLevel: "error",
	experimental: { disableExperimentalWarning: true },
});

async function diagnostic({ path, source }) {
	const url = "/" + path.split("/").map(encodeURIComponent).join("/");
	const response = await worker.fetch(url, { method: "POST", body: source });
	if (!response.ok) throw new Error(path + " returned HTTP " + response.status);
	const { themed, reason, html } = await response.json();
	if (typeof themed !== "boolean" || !html?.trim()) throw new Error(path + " has no usable preview");
	if (!themed && !reason?.trim()) throw new Error(path + " has no fallback reason");
	return themed ? null : reason;
}

try {
	const failures = Object.create(null);
	let rendered = 0;
	for (const page of pages) {
		const reason = await diagnostic(page);
		if (!reason) {
			rendered++;
			continue;
		}

		const group = (failures[reason] ??= []);
		group.push(page.path);
	}
	const report = { commit: catalog.commit, pages: pages.length, rendered, failures };
	console.log(JSON.stringify(report, null, 2));
} finally {
	await worker.stop();
}
