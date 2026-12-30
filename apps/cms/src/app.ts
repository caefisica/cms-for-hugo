import { localEngine } from "./local-engine.js";
import { protectAdmin } from "./auth.js";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { createCmsApi, type CmsRuntime } from "./api.js";
import { assertHugoTargetClean, exportStoreToHugo } from "./exporter.js";
import { publishStoreToGitHub } from "./github.js";
import { createNodeCmsStore } from "./node-store.js";
import { readSiteFiles } from "./site-files.js";
import type { CmsStore } from "./store.js";

export interface CmsAppOptions {
	databasePath: string;
	hugoSiteDir: string;
	adminDistDir?: string;
	access?: { origin: string; secret?: string };
}

export function createNodeRuntime(hugoSiteDir: string): CmsRuntime {
	const engine = localEngine(hugoSiteDir);

	function exportPublished(store: CmsStore) {
		const files = exportStoreToHugo(store, hugoSiteDir);
		store.setGitFiles(readSiteFiles(hugoSiteDir));
		return files;
	}

	return {
		preview: engine.preview,
		assertPublishReady: () => assertHugoTargetClean(hugoSiteDir),
		exportPublished,
		importHugo: async (store) => {
			assertHugoTargetClean(hugoSiteDir);
			const pages = await engine.importHugo(store);
			exportPublished(store);
			return pages;
		},
		publishGitHub: (store, input) =>
			publishStoreToGitHub(store, { repo: input.repo!, branch: input.branch!, baseBranch: input.baseBranch }),
		githubTarget: () => ({
			repo: process.env.CMS_FOR_HUGO_GITHUB_REPO,
			branch: process.env.CMS_FOR_HUGO_GITHUB_BRANCH,
		}),
	};
}

export function createCmsApp(options: CmsAppOptions): Hono {
	const store = createNodeCmsStore(options.databasePath);
	const api = createCmsApi(store, createNodeRuntime(options.hugoSiteDir));
	const app = new Hono();
	const secured = options.access ? protectAdmin(api, store.db, options.access.origin, options.access.secret) : api;
	app.all("/admin/api/*", (c) => secured.fetch(c.req.raw));

	const adminDist = options.adminDistDir ?? fileURLToPath(new URL("../../admin/dist", import.meta.url));
	app.get("/admin", (c) => c.redirect("/admin/"));
	app.use(
		"/admin/*",
		serveStatic({
			root: adminDist,
			rewriteRequestPath: (path) => path.replace(/^\/admin/, "") || "/",
		}),
	);
	app.get("/admin/*", (c) => {
		const index = `${adminDist}/index.html`;
		if (!existsSync(index)) return c.text("Admin bundle is not built. Run bun run build.", 503);
		return c.html(readFileSync(index, "utf8"));
	});
	app.get("/", (c) => c.redirect("/admin/"));
	return app;
}

export function startCmsServer(options: CmsAppOptions & { port: number; hostname?: string }): void {
	const origin = "http://localhost:" + options.port;
	const secret = process.env.CMS_ADMIN_PASSWORD ?? crypto.randomUUID();
	if (!process.env.CMS_ADMIN_PASSWORD) console.log("First passkey setup code", secret);
	const app = createCmsApp({ ...options, access: { origin, secret } });
	serve({ fetch: app.fetch, port: options.port, hostname: options.hostname ?? "127.0.0.1" }, (info) => {
		console.log(`cms-for-hugo listening at ${origin}/admin/`);
	});
}
