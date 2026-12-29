import assert from "node:assert/strict";
import { unstable_dev } from "wrangler";

const worker = await unstable_dev("preview-worker.ts", {
	local: true,
	port: 0,
	compatibilityDate: "2026-12-16",
	compatibilityFlags: ["nodejs_compat"],
	experimental: { disableExperimentalWarning: true },
});

try {
	for (const title of ["First", "Second"]) {
		const body = [
			"---",
			"title: " + title,
			"---",
			"## Hello",
			"![Art](art.png)",
			"",
			"| Gold | Mark |",
			"| --- | --- |",
			"| A | B |",
			"",
			"<script>alert(1)</script>",
		].join("\n");
		const response = await worker.fetch("/", { method: "POST", body });
		if (!response.ok) throw new Error((await response.text()).slice(0, 500));
		const { markdown } = await response.json();
		assert.ok(markdown.includes("<h1>" + title + "</h1>"));
		assert.match(markdown, /<table>/);
		assert.match(markdown, /data:image\/png;base64,AQID/);
		assert.doesNotMatch(markdown, /<script>|title:/);
	}
	console.log("Goldmark rendered two isolated previews in workerd");
} finally {
	await worker.stop();
}
