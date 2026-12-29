import { execFile } from "node:child_process";
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { promisify } from "node:util";
import { parse } from "csv-parse/sync";
import type { CmsRuntime } from "./api.js";

const run = promisify(execFile);

export function previewSite(site: string): NonNullable<CmsRuntime["preview"]> {
	return async (path, source, files) => {
		const root = await mkdtemp(join(tmpdir(), "cms-preview-"));
		try {
			const allowed = [
				"assets",
				"content",
				"layouts",
				"config",
				"themes",
				"data",
				"i18n",
				"archetypes",
				"_vendor",
				"go.mod",
				"go.sum",
			];
			for (const name of await readdir(site)) {
				if (!allowed.includes(name) && !/^(hugo|config)\.(toml|yaml|json)$/.test(name)) continue;
				await cp(join(site, name), join(root, name), {
					recursive: true,
					filter: async (file) => !(await lstat(file)).isSymbolicLink(),
				});
			}
			const target = join(root, path);
			await mkdir(dirname(target), { recursive: true });
			await writeFile(target, source);
			for (const file of files) await writeFile(join(dirname(target), file.filename), new Uint8Array(file.data));

			const base = "https://preview.invalid/";
			const options = {
				timeout: 30000,
				maxBuffer: 4194304,
				env: { PATH: process.env.PATH, HOME: process.env.HOME, HUGO_BASEURL: base },
			};
			const { stdout } = await run("hugo", ["list", "all", "--source", root], options);
			const rows = parse(stdout, { columns: true }) as { path: string; permalink: string }[];
			const entry = rows.find((row) => row.path === path);
			if (!entry) throw new Error("Hugo could not find this page");

			await run(
				"hugo",
				["--source", root, "--buildDrafts", "--buildFuture", "--buildExpired", "--baseURL", base],
				options,
			);
			const url = decodeURIComponent(new URL(entry.permalink).pathname);
			const output = join(root, "public");
			const file = resolve(output, "." + url + (url.endsWith("/") ? "index.html" : ""));
			if (!file.startsWith(output + sep) || !file.endsWith(".html")) throw new Error("Expected HTML output");
			return await readFile(file, "utf8");
		} finally {
			await rm(root, { recursive: true, force: true });
		}
	};
}
