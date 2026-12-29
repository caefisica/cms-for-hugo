import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { createCmsApi, type CmsRuntime } from "./api.js";
import { assertHugoTargetClean, exportStoreToHugo } from "./exporter.js";
import { publishStoreToGitHub } from "./github.js";
import { importHugoContent } from "./importer.js";
import { createNodeCmsStore } from "./node-store.js";

export interface CmsAppOptions {
	databasePath: string;
	hugoSiteDir: string;
	adminDistDir?: string;
}

export function createNodeRuntime(hugoSiteDir: string): CmsRuntime {
	return {
		assertPublishReady: () => assertHugoTargetClean(hugoSiteDir),
		exportPublished: (store) => exportStoreToHugo(store, hugoSiteDir),
		importHugo: (store) => {
			assertHugoTargetClean(hugoSiteDir);
			return importHugoContent(store, hugoSiteDir);
		},
		publishGitHub: (store, input) => publishStoreToGitHub(store, { repo: input.repo!, branch: input.branch!, baseBranch: input.baseBranch }),
		githubTarget: () => ({
			repo: process.env.CMS_FOR_HUGO_GITHUB_REPO,
			branch: process.env.CMS_FOR_HUGO_GITHUB_BRANCH,
		}),
	};
}

export function createCmsApp(options: CmsAppOptions): Hono {
	const store = createNodeCmsStore(options.databasePath);
	const app = createCmsApi(store, createNodeRuntime(options.hugoSiteDir));

	const adminDist = options.adminDistDir ?? fileURLToPath(new URL("../../admin/dist", import.meta.url));
	app.get("/_emdash/admin", (c) => c.redirect("/_emdash/admin/"));
	app.use(
		"/_emdash/admin/*",
		serveStatic({
			root: adminDist,
			rewriteRequestPath: (path) => path.replace(/^\/_emdash\/admin/, "") || "/",
		}),
	);
	app.get("/_emdash/admin/*", (c) => {
		const index = `${adminDist}/index.html`;
		if (!existsSync(index)) return c.text("Admin bundle is not built. Run bun run build.", 503);
		return c.html(readFileSync(index, "utf8"));
	});
	app.get("/", (c) => c.redirect("/_emdash/admin/"));
	return app;
}

export function startCmsServer(options: CmsAppOptions & { port: number; hostname?: string }): void {
	const app = createCmsApp(options);
	serve({ fetch: app.fetch, port: options.port, hostname: options.hostname ?? "127.0.0.1" }, (info) => {
		console.log(`cms-for-hugo listening at http://${info.address}:${info.port}/_emdash/admin/`);
	});
}
