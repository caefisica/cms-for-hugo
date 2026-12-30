import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { unstable_dev } from "wrangler";

const site = "../../../fixtures/basic-site";
const article = "content/posts/imported/index.md";

function nativePreview(path, source) {
	const result = execFileSync("go", ["run", ".", "../../fixtures/basic-site", "preview"], {
		cwd: "../../engine",
		input: JSON.stringify({ path, source }),
		encoding: "utf8",
	});
	return JSON.parse(result);
}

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
		const response = await worker.fetch("/" + article, { method: "POST", body });
		if (!response.ok) throw new Error((await response.text()).slice(0, 500));
		const { html: markdown, themed } = await response.json();
		assert.equal(themed, true);
		assert.ok(markdown.includes("<h1>" + title + "</h1>"));
		assert.match(markdown, /<table>/);
		assert.match(markdown, /data:image\/png;base64,AQID/);
		assert.doesNotMatch(markdown, /<script>|title:/);
	}
	const body = readFileSync(site + "/" + article, "utf8");
	const cases = [
		[article, body],
		[article, "---\ntitle: Navigation\nlayout: navigation\n---\n"],
		[article, '---\ntitle: Paired\n---\n{{< details "Solución" >}}\n\nFirst **step**.\n\nSecond.\n\n{{< /details >}}\n\nAfter.'],
		[article, '---\ntitle: Note\n---\n{{< note "Solución" "A & B" />}}'],
		[article, '---\ntitle: Note\n---\n{{< note text="A & B" />}}'],
		["content/_index.md", "---\ntitle: Home\n---\n"],
		[article, "---\ntitle: Edited\nlayout: terms\ntags: [physics, waves]\n---\n"],
		[article, "---\ntitle: Revised\nlayout: terms\ntags: [optics]\n---\n"],
	];
	const normalize = (html) => html.replace(/>\s+</g, "><").trim();
	for (const [path, source] of cases) {
		const response = await worker.fetch("/" + path, { method: "POST", body: source });
		const preview = await response.json();
		assert.equal(preview.themed, true, preview.reason);
		assert.equal(normalize(preview.html), normalize(nativePreview(path, source)));
	}

	for (const [source, reason] of [
		["{{< unknown >}}", /unknown shortcode/],
		['{{< note "first" text="second" />}}', /cannot mix/],
		['{{< pdf file="article.pdf" />}}', /closing syntax/],
		['{{< note text="Missing close" >}}', /closing syntax/],
		['{{< details "Title" >}}\n\nText\n\n{{< /other >}}', /closing syntax/],
	]) {
		const invalid = await worker.fetch("/" + article, { method: "POST", body: source });
		const fallback = await invalid.json();
		assert.equal(fallback.themed, false);
		assert.match(fallback.reason, reason);
	}
	console.log("Worker theme, shortcode, home and taxonomy previews matched Hugo");
} finally {
	await worker.stop();
}
