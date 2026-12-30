/** The Worker in front of a staged site. It answers nobody without a ticket that the CMS signed. */

interface Env {
	ASSETS: { fetch(request: Request): Promise<Response> };
	STAGE_KEY?: string;
}

interface Site {
	fetch?(request: Request, env: Env, context: unknown): Response | Promise<Response>;
}

/** Wrangler's run_worker_first: every path, none, or a list of patterns where "!" excludes. */
export type WorkerFirst = boolean | string[];

const COOKIE = "__Host-cms-stage";

async function isValidTicket(ticket: string | null | undefined, key: string | undefined) {
	const [, expires, signature] = ticket?.match(/^(\d{1,16})\.([0-9a-f]{64})$/) ?? [];
	if (!key || !expires || !signature || Number(expires) <= Date.now()) return false;

	const encoder = new TextEncoder();
	const algorithm = { name: "HMAC", hash: "SHA-256" };
	const hmacKey = await crypto.subtle.importKey("raw", encoder.encode(key), algorithm, false, ["verify"]);
	const bytes = Uint8Array.from(signature.match(/../g)!, (pair) => parseInt(pair, 16));
	return crypto.subtle.verify("HMAC", hmacKey, bytes, encoder.encode(expires));
}

function readCookie(request: Request) {
	const cookies = (request.headers.get("Cookie") ?? "").split(/; */);
	return cookies.find((cookie) => cookie.startsWith(COOKIE + "="))?.slice(COOKIE.length + 1);
}

function denied() {
	return new Response("This staging site is private. Open it from the CMS, or ask for a new link.\n", {
		status: 401,
		headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" },
	});
}

function signIn(ticket: string) {
	const maxAge = Math.floor((Number(ticket.split(".")[0]) - Date.now()) / 1000);
	return new Response(null, {
		status: 302,
		headers: {
			Location: "/",
			"Set-Cookie": `${COOKIE}=${ticket}; Path=/; Max-Age=${maxAge}; Secure; HttpOnly; SameSite=Lax`,
			"Cache-Control": "no-store",
			"Referrer-Policy": "no-referrer",
		},
	});
}

function matches(pattern: string, path: string) {
	const source = pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"));
	return new RegExp("^" + source.join(".*") + "$").test(path);
}

function runsFirst(workerFirst: WorkerFirst, path: string) {
	if (typeof workerFirst === "boolean") return workerFirst;
	const excluded = workerFirst.some((pattern) => pattern.startsWith("!") && matches(pattern.slice(1), path));
	return !excluded && workerFirst.some((pattern) => matches(pattern, path));
}

/** Serves a request as Cloudflare would if the site had no gate. */
async function serve(request: Request, env: Env, context: unknown, site: Site | undefined, workerFirst: WorkerFirst) {
	if (site?.fetch && runsFirst(workerFirst, new URL(request.url).pathname)) return site.fetch(request, env, context);
	const asset = await env.ASSETS.fetch(request.clone());
	const missing = asset.status === 404 || asset.status === 405;
	return missing && site?.fetch ? site.fetch(request, env, context) : asset;
}

export function gate(site: Site | undefined, workerFirst: WorkerFirst) {
	return {
		async fetch(request: Request, env: Env, context: unknown) {
			const url = new URL(request.url);
			if (url.pathname === "/.cms-stage") {
				const ticket = url.searchParams.get("ticket");
				return ticket && (await isValidTicket(ticket, env.STAGE_KEY)) ? signIn(ticket) : denied();
			}
			if (!(await isValidTicket(readCookie(request), env.STAGE_KEY))) return denied();

			const served = await serve(request, env, context, site, workerFirst);
			const response = new Response(served.body, served);
			response.headers.set("Cache-Control", "private, no-cache");
			response.headers.set("X-Robots-Tag", "noindex");
			return response;
		},
	};
}
