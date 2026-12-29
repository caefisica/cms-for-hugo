import { parameters } from "../apps/cms/src/metadata";
import { execFileSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { resolve } from "node:path";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const siteDist = `${root}/apps/site/dist`;
const adminDist = `${root}/apps/admin/dist`;
const output = `${root}/apps/cloudflare/dist/assets`;

if (!existsSync(adminDist)) throw new Error("apps/admin/dist is missing; run bun run build first");

rmSync(output, { recursive: true, force: true });
mkdirSync(`${output}/admin`, { recursive: true });
if (existsSync(siteDist)) cpSync(siteDist, output, { recursive: true });
cpSync(adminDist, `${output}/admin`, { recursive: true });

function buildCatalog(site: string) {
	const commit = execFileSync("git", ["-C", site, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
	const bytes = execFileSync("go", ["run", ".", resolve(site), "index"], {
		cwd: resolve(root, "apps/engine"),
		maxBuffer: 24 * 1024 * 1024,
	});
	const { pages, config, layouts } = JSON.parse(bytes.toString("utf8"));
	const index = pages.map(({ source, ...page }: { source: string }) => ({ ...page, params: parameters(source) }));
	const theme = gzipSync(JSON.stringify({ config, layouts, pages: index })).toString("base64");
	return { commit, theme, data: gzipSync(JSON.stringify(pages)).toString("base64") };
}

execFileSync("go", ["build", "-trimpath", "-ldflags=-s -w", "-o", resolve(output, "../markdown.wasm"), "./markdown"], {
	cwd: resolve(root, "apps/engine"),
	env: { ...process.env, GOOS: "wasip1", GOARCH: "wasm", CGO_ENABLED: "0" },
});

const site = process.env.HUGO_SITE_DIR;
const catalog = site ? buildCatalog(site) : null;
writeFileSync(resolve(output, "../catalog.js"), "export const catalog = " + JSON.stringify(catalog) + ";\n");

console.log(`built Cloudflare assets in ${output}`);
