import { DurableObject } from "cloudflare:workers";
import type { Hono } from "hono";
import { createCmsApi, RuntimeUnavailableError, type CmsRuntime, type GitHubTargetRequest } from "./api.js";
import { materializeStore } from "./export-plan.js";
import { publishFilesToGitHub } from "./github-api.js";
import { CmsStore, type SqlDatabase, type SqlStatement } from "./store.js";

interface Env {
	ASSETS: Fetcher;
	CMS_STORE: DurableObjectNamespace;
	CMS_ADMIN_PASSWORD?: string;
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

function sameSecret(left: string, right: string): boolean {
	const leftBytes = new TextEncoder().encode(left);
	const rightBytes = new TextEncoder().encode(right);
	if (leftBytes.length !== rightBytes.length) return false;
	let difference = 0;
	for (let index = 0; index < leftBytes.length; index += 1) difference |= leftBytes[index] ^ rightBytes[index];
	return difference === 0;
}

function decodeBase64Utf8(value: string): string {
	const binary = atob(value);
	const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
	return new TextDecoder().decode(bytes);
}

function adminAuthorized(request: Request, password: string | undefined): boolean {
	if (!password) return false;
	const encoded = request.headers.get("authorization")?.match(/^Basic\s+(\S+)\s*$/i)?.[1];
	if (!encoded) return false;
	let credentials: string;
	try {
		credentials = decodeBase64Utf8(encoded);
	} catch {
		return false;
	}
	const separator = credentials.indexOf(":");
	if (separator === -1) return false;
	return credentials.slice(0, separator) === "admin" && sameSecret(credentials.slice(separator + 1), password);
}

function authenticationRequired(): Response {
	return new Response("Authentication required", {
		status: 401,
		headers: { "www-authenticate": 'Basic realm="cms-for-hugo", charset="UTF-8"' },
	});
}

export default {
	async fetch(request, env): Promise<Response> {
		const url = new URL(request.url);
		if (url.pathname.startsWith("/_emdash") && !adminAuthorized(request, env.CMS_ADMIN_PASSWORD)) return authenticationRequired();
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
