import { execFileSync } from "node:child_process";
import { gzipSync } from "node:zlib";
import { resolve } from "node:path";
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Catalog } from "../apps/cms/src/catalog";
import type { Inventory } from "../apps/cms/src/engine";

/** The address that the engine gives the site. A page with another one is not part of it. */
const ENGINE_ORIGIN = "https://preview.invalid";

const root = fileURLToPath(new URL("..", import.meta.url));
const siteDist = `${root}/apps/site/dist`;
const adminDist = `${root}/apps/admin/dist`;
const output = `${root}/apps/cloudflare/dist/assets`;

if (!existsSync(adminDist)) throw new Error("apps/admin/dist is missing; run bun run build first");

rmSync(output, { recursive: true, force: true });
mkdirSync(`${output}/admin`, { recursive: true });
if (existsSync(siteDist)) cpSync(siteDist, output, { recursive: true });
cpSync(adminDist, `${output}/admin`, { recursive: true });

function buildCatalog(site: string): Catalog {
	const commit = execFileSync("git", ["-C", site, "rev-parse", "HEAD"], { encoding: "utf8" }).trim();
	const inventory = execFileSync("go", ["run", ".", resolve(site), "discover"], {
		cwd: resolve(root, "apps/engine"),
		encoding: "utf8",
		maxBuffer: 24 * 1024 * 1024,
	});
	const { languages, pages } = JSON.parse(inventory) as Inventory;
	const addresses = Object.fromEntries(
		pages.flatMap(({ path, permalink }) => {
			const url = permalink && new URL(permalink);
			return url && url.origin === ENGINE_ORIGIN ? [[path, url.pathname.slice(1)]] : [];
		}),
	);
	const sources = pages.map(({ path, source }) => ({ path, source }));
	return { commit, languages, addresses, data: gzipSync(JSON.stringify(sources)).toString("base64") };
}

const site = process.env.HUGO_SITE_DIR;
const catalog = site ? buildCatalog(site) : null;
writeFileSync(resolve(output, "../catalog.js"), "export const catalog = " + JSON.stringify(catalog) + ";\n");

console.log(`built Cloudflare assets in ${output}`);
