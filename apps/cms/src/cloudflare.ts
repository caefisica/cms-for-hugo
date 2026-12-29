import { DurableObject } from "cloudflare:workers";
import type { Hono } from "hono";
import { createCmsApi, RuntimeUnavailableError, type CmsRuntime, type GitHubTargetRequest } from "./api.js";
import { materializeStore } from "./export-plan.js";
import { publishFilesToGitHub } from "./github-api.js";
import { CmsStore, type SqlDatabase, type SqlStatement } from "./store.js";

interface Env {
	ASSETS: Fetcher;
	CMS_STORE: DurableObjectNamespace;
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

function createCloudflareRuntime(env: Env): CmsRuntime {
	function target(input: GitHubTargetRequest = {}) {
		const repo = input.repo ?? env.CMS_FOR_HUGO_GITHUB_REPO;
		const branch = input.branch ?? env.CMS_FOR_HUGO_GITHUB_BRANCH;
		if (!env.GITHUB_TOKEN) throw new RuntimeUnavailableError("The GITHUB_TOKEN secret is required");
		if (!repo || !branch) throw new RuntimeUnavailableError("CMS_FOR_HUGO_GITHUB_REPO and CMS_FOR_HUGO_GITHUB_BRANCH are required");
		return { repo, branch, token: env.GITHUB_TOKEN };
	}

	async function publish(store: CmsStore, input: GitHubTargetRequest = {}) {
		return publishFilesToGitHub(materializeStore(store), { ...target(input), baseBranch: input.baseBranch });
	}

	return {
		assertPublishReady: () => {
			target();
		},
		exportPublished: async (store) => (await publish(store)).files.map((path) => ({ path })),
		importHugo: () => {
			throw new RuntimeUnavailableError("Hugo import is available in the local filesystem runtime");
		},
		publishGitHub: (store, input) => publish(store, input),
		githubTarget: () => ({ repo: env.CMS_FOR_HUGO_GITHUB_REPO, branch: env.CMS_FOR_HUGO_GITHUB_BRANCH }),
	};
}

export class CmsStoreDurableObject extends DurableObject<Env> {
	private readonly app: Hono;

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		const store = new CmsStore(new DurableSqlDatabase(ctx.storage));
		this.app = createCmsApi(store, createCloudflareRuntime(env));
	}

	fetch(request: Request): Promise<Response> | Response {
		return this.app.fetch(request);
	}
}

function assetPathForAdmin(pathname: string): string {
	return pathname.split("/").at(-1)?.includes(".") ? pathname : "/_emdash/admin/";
}

export default {
	async fetch(request, env): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname.startsWith("/_emdash/api")) {
			const id = env.CMS_STORE.idFromName("primary");
			return env.CMS_STORE.get(id).fetch(request);
		}
		if (url.pathname === "/") return Response.redirect(new URL("/_emdash/admin/", url), 302);
		if (url.pathname === "/_emdash/admin") return Response.redirect(new URL("/_emdash/admin/", url), 302);
		if (url.pathname.startsWith("/_emdash/admin/")) {
			const assetUrl = new URL(assetPathForAdmin(url.pathname), url);
			return env.ASSETS.fetch(new Request(assetUrl, request));
		}
		return env.ASSETS.fetch(request);
	},
} satisfies ExportedHandler<Env>;
