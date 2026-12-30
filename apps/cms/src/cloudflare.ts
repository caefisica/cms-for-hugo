import { workerPreview } from "./worker-preview.js";
import { catalog as inventory } from "../../cloudflare/dist/catalog.js";
import { importCatalog } from "./catalog.js";
import { protectAdmin } from "./auth.js";
import { DurableObject } from "cloudflare:workers";
import type { Hono } from "hono";
import { createCmsApi, RuntimeUnavailableError, type CmsRuntime, type GitHubTargetRequest } from "./api.js";
import { currentCommit, publishFilesToGitHub, startStageBuild } from "./github-api.js";
import { stageCiRoutes } from "./stage-ci.js";
import { Stages } from "./stages.js";
import { CmsStore, type SqlDatabase, type SqlStatement } from "./store.js";

interface Env {
	ASSETS: Fetcher;
	CMS_STORE: DurableObjectNamespace;
	CMS_ADMIN_PASSWORD?: string;
	CMS_ADMIN_ORIGIN?: string;
	GITHUB_TOKEN?: string;
	CMS_FOR_HUGO_GITHUB_REPO?: string;
	CMS_FOR_HUGO_GITHUB_BRANCH?: string;
}

class DurableSqlStatement implements SqlStatement {
	constructor(
		private readonly sql: SqlStorage,
		private readonly query: string,
	) {}

	run(...params: unknown[]): void {
		this.sql.exec(this.query, ...(params as never[]));
	}

	get(...params: unknown[]): unknown {
		return this.sql.exec(this.query, ...(params as never[])).toArray()[0];
	}

	all(...params: unknown[]): unknown[] {
		return this.sql.exec(this.query, ...(params as never[])).toArray();
	}
}

class DurableSqlDatabase implements SqlDatabase {
	constructor(private readonly storage: DurableObjectStorage) {}

	exec(sql: string): void {
		this.storage.sql.exec(sql);
	}

	prepare(sql: string): SqlStatement {
		return new DurableSqlStatement(this.storage.sql, sql);
	}

	transaction<T>(work: () => T): T {
		return this.storage.transactionSync(work);
	}
}

function createCloudflareRuntime(env: Env, workspace: CmsStore): CmsRuntime {
	const catalog = inventory;
	function target(input: GitHubTargetRequest = {}) {
		const repo = input.repo ?? env.CMS_FOR_HUGO_GITHUB_REPO;
		const branch = input.branch ?? env.CMS_FOR_HUGO_GITHUB_BRANCH;
		if (!env.GITHUB_TOKEN) throw new RuntimeUnavailableError("The GITHUB_TOKEN secret is required");
		if (!repo || !branch)
			throw new RuntimeUnavailableError("CMS_FOR_HUGO_GITHUB_REPO and CMS_FOR_HUGO_GITHUB_BRANCH are required");
		return { repo, branch, token: env.GITHUB_TOKEN };
	}

	async function publish(store: CmsStore, input: GitHubTargetRequest = {}) {
		return publishFilesToGitHub(store, { ...target(input), baseBranch: input.baseBranch });
	}

	return {
		preview: (path, source, files) => workerPreview(path, source, files, workspace),
		importHugo: catalog ? (store) => importCatalog(store, catalog, target()) : undefined,
		assertPublishReady: () => {
			target();
		},
		exportPublished: async (store) => (await publish(store)).files.map((path) => ({ path })),
		publishGitHub: (store, input) => publish(store, input),
		staging: {
			currentCommit: () => currentCommit(target()),
			build: (stage) => startStageBuild(target(), stage),
		},
		githubTarget: () => ({ repo: env.CMS_FOR_HUGO_GITHUB_REPO, branch: env.CMS_FOR_HUGO_GITHUB_BRANCH }),
	};
}

export class CmsStoreDurableObject extends DurableObject<Env> {
	private readonly app: Hono;
	private readonly ci: Hono;
	private readonly wake: () => Promise<void>;

	alarm() {
		return this.wake();
	}

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		const store = new CmsStore(new DurableSqlDatabase(ctx.storage));
		const api = createCmsApi(store, { ...createCloudflareRuntime(env, store), setAlarm: (due) => ctx.storage.setAlarm(due) });
		this.wake = api.wake;
		const origin = env.CMS_ADMIN_ORIGIN;
		if (!origin) throw new Error("The CMS_ADMIN_ORIGIN secret is required");

		this.app = protectAdmin(api, store.db, origin, env.CMS_ADMIN_PASSWORD);
		this.ci = stageCiRoutes(new Stages(store), {
			origin,
			repo: env.CMS_FOR_HUGO_GITHUB_REPO,
			branch: env.CMS_FOR_HUGO_GITHUB_BRANCH,
		});
	}

	fetch(request: Request): Promise<Response> | Response {
		// CI has no passkey, so its routes check GitHub's signed token instead.
		const fromCi = new URL(request.url).pathname.startsWith("/admin/api/ci/");
		return (fromCi ? this.ci : this.app).fetch(request);
	}
}

function assetPathForAdmin(pathname: string): string {
	return pathname.split("/").at(-1)?.includes(".") ? pathname : "/admin/";
}

export default {
	async fetch(request, env): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname.startsWith("/admin/api")) {
			const id = env.CMS_STORE.idFromName("primary");
			return env.CMS_STORE.get(id).fetch(request);
		}
		if (url.pathname === "/admin") return Response.redirect(new URL("/admin/", url), 302);
		if (url.pathname.startsWith("/admin/")) {
			const assetUrl = new URL(assetPathForAdmin(url.pathname), url);
			return env.ASSETS.fetch(new Request(assetUrl, request));
		}
		return env.ASSETS.fetch(request);
	},
} satisfies ExportedHandler<Env>;
