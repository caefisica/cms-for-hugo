import { catalog as inventory } from "../../cloudflare/dist/catalog.js";
import { importCatalog } from "./catalog.js";
import { protectAdmin } from "./auth.js";
import { DurableObject } from "cloudflare:workers";
import type { Hono } from "hono";
import { createCmsApi, RuntimeUnavailableError, type CmsRuntime } from "./api.js";
import { ciRoutes } from "./ci.js";
import { githubSite, parseSignature } from "./github-api.js";
import { readLivePage } from "./live-page.js";
import { githubLogin, googleLogin, type LoginProviders } from "./login-providers.js";
import { Publications } from "./publications.js";
import { Stages } from "./stages.js";
import { CmsStore, type SqlDatabase, type SqlStatement } from "./store.js";
import { workersAiWriter } from "./workers-ai.js";

interface Env {
	AI?: Ai;
	ASSETS: Fetcher;
	CMS_STORE: DurableObjectNamespace;
	CMS_ADMIN_PASSWORD?: string;
	CMS_ADMIN_ORIGIN?: string;
	GITHUB_TOKEN?: string;
	CMS_FOR_HUGO_GITHUB_REPO?: string;
	CMS_FOR_HUGO_GITHUB_BRANCH?: string;
	CMS_FOR_HUGO_COMMITTER?: string;
	CMS_FOR_HUGO_SITE_URL?: string;
	CMS_FOR_HUGO_GITHUB_CLIENT_ID?: string;
	CMS_FOR_HUGO_GITHUB_CLIENT_SECRET?: string;
	CMS_FOR_HUGO_GOOGLE_CLIENT_ID?: string;
	CMS_FOR_HUGO_GOOGLE_CLIENT_SECRET?: string;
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
	const catalog = inventory;
	function target() {
		const { CMS_FOR_HUGO_GITHUB_REPO: repo, CMS_FOR_HUGO_GITHUB_BRANCH: branch } = env;
		if (!env.GITHUB_TOKEN) throw new RuntimeUnavailableError("The GITHUB_TOKEN secret is required");
		if (!repo || !branch)
			throw new RuntimeUnavailableError("CMS_FOR_HUGO_GITHUB_REPO and CMS_FOR_HUGO_GITHUB_BRANCH are required");
		const committer = env.CMS_FOR_HUGO_COMMITTER;
		return { repo, branch, token: env.GITHUB_TOKEN, committer: committer ? parseSignature(committer) : undefined };
	}

	const siteUrl = env.CMS_FOR_HUGO_SITE_URL || undefined;
	return {
		siteUrl,
		livePage: siteUrl
			? (page, languages) => readLivePage(siteUrl, page, catalog?.addresses ?? {}, languages)
			: undefined,
		importHugo: catalog ? (store) => importCatalog(store, catalog, target()) : undefined,
		assertPublishReady: () => {
			target();
		},
		readFile: ({ sha }) => githubSite(target()).read(sha),
		github: () => githubSite(target()),
		write: env.AI && workersAiWriter(env.AI),
	};
}

/** Offers each provider whose client ID and secret are both set. */
function loginProviders(env: Env): LoginProviders {
	const {
		CMS_FOR_HUGO_GITHUB_CLIENT_ID: github,
		CMS_FOR_HUGO_GITHUB_CLIENT_SECRET: githubSecret,
		CMS_FOR_HUGO_GOOGLE_CLIENT_ID: google,
		CMS_FOR_HUGO_GOOGLE_CLIENT_SECRET: googleSecret,
	} = env;
	return {
		...(github && githubSecret && { github: githubLogin({ id: github, secret: githubSecret }) }),
		...(google && googleSecret && { google: googleLogin({ id: google, secret: googleSecret }) }),
	};
}

export class CmsStoreDurableObject extends DurableObject<Env> {
	private readonly app: Hono;
	private readonly ci: ReturnType<typeof ciRoutes>;
	private readonly wake: () => Promise<void>;

	alarm() {
		return this.wake();
	}

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		const store = new CmsStore(new DurableSqlDatabase(ctx.storage));
		const runtime = createCloudflareRuntime(env);
		const providers = loginProviders(env);
		const api = createCmsApi(store, {
			...runtime,
			setAlarm: (due) => ctx.storage.setAlarm(due),
			githubLogin: Boolean(providers.github),
		});
		this.wake = api.wake;
		const origin = env.CMS_ADMIN_ORIGIN;
		if (!origin) throw new Error("The CMS_ADMIN_ORIGIN secret is required");

		this.app = protectAdmin(api, store.db, { origin, secret: env.CMS_ADMIN_PASSWORD, providers });
		this.ci = ciRoutes(new Stages(store), new Publications(store, runtime), {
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
