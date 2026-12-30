import { Hono, type Context, type Next } from "hono";
import { createRemoteJWKSet, jwtVerify, type JWTPayload } from "jose";
import type { Publications } from "./publications.js";
import { requestFields } from "./request-fields.js";
import type { StageReport, Stages } from "./stages.js";

const ISSUER = "https://token.actions.githubusercontent.com";

/** The event that the CMS sends to start a staging build. */
const STAGE_EVENTS = ["repository_dispatch"];
/** The events that deploy the site. A pull request is not one of them, so it cannot report a deploy. */
const DEPLOY_EVENTS = ["push", "workflow_dispatch", "schedule"];

export interface CiOptions {
	/** The address of this CMS, which the token must be issued for. */
	origin: string;
	/** The site's repository, as owner/name. */
	repo?: string;
	branch?: string;
}

type CiEnv = { Variables: { claims: JWTPayload } };

/** The routes that the site's own GitHub workflows use. GitHub's signed token says which workflow is asking. */
export function ciRoutes(stages: Stages, publications: Publications, { origin, repo, branch }: CiOptions) {
	const signingKeys = createRemoteJWKSet(new URL(ISSUER + "/.well-known/jwks"));
	const app = new Hono<CiEnv>().basePath("/admin/api/ci");

	/** The token's claims, if a workflow on the site's own branch sent it. */
	async function siteClaims(header = "") {
		const token = header.match(/^Bearer (.+)$/)?.[1];
		if (!token || !repo || !branch) return;
		try {
			const { payload } = await jwtVerify(token, signingKeys, {
				issuer: ISSUER,
				audience: origin,
				algorithms: ["RS256"],
				requiredClaims: ["exp"],
			});
			const ours = String(payload.repository).toLowerCase() === repo.toLowerCase();
			if (ours && payload.ref === "refs/heads/" + branch) return payload;
		} catch {
			return;
		}
	}

	function onlyFor(events: string[]) {
		return async (c: Context<CiEnv>, next: Next) => {
			c.header("Cache-Control", "no-store");
			const claims = await siteClaims(c.req.header("Authorization"));
			if (!claims || !events.includes(String(claims.event_name))) return c.text("Unauthorized", 401);
			c.set("claims", claims);
			await next();
		};
	}

	app.use("/stages/*", onlyFor(STAGE_EVENTS));
	app.use("/deployments", onlyFor(DEPLOY_EVENTS));

	app.get("/stages/:id", (c) => {
		const plan = stages.plan(c.req.param("id"));
		return plan ? c.json(plan) : c.text("Unknown stage", 404);
	});

	app.get("/stages/:id/files/:file", (c) => {
		const content = stages.content(c.req.param("id"), c.req.param("file"));
		return content === undefined ? c.text("Unknown file", 404) : c.body(content);
	});

	app.post("/stages/:id", async (c) => {
		const report = parseStageReport(await c.req.json().catch(() => undefined));
		if (!report) return c.text("Invalid report", 400);
		return stages.report(c.req.param("id"), report) ? c.body(null, 204) : c.text("Unknown stage", 404);
	});

	app.post("/stages/:id/forget", async (c) => {
		const ids = await c.req.json().catch(() => undefined);
		if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string")) return c.text("Invalid list", 400);
		stages.forget(ids);
		return c.body(null, 204);
	});

	app.post("/deployments", async (c) => {
		const status = (await requestFields(c).catch(() => undefined))?.status;
		if (status !== "live" && status !== "failed") return c.text("Invalid report", 400);

		// The commit and the run come from the signed token, so a workflow can only report on itself.
		const { sha, repository, run_id } = c.get("claims");
		const run = `https://github.com/${repository}/actions/runs/${run_id}`;
		await publications.report({ status, commit: String(sha), run });
		return c.body(null, 204);
	});

	return app;
}

function parseStageReport(value: unknown): StageReport | undefined {
	if (typeof value !== "object" || value === null) return;
	const { status, url, error } = value as Record<string, unknown>;
	if (status !== "building" && status !== "ready" && status !== "failed") return;
	if (error !== undefined && typeof error !== "string") return;
	if (status !== "ready") return { status, error };
	if (typeof url !== "string" || !URL.canParse(url) || new URL(url).protocol !== "https:") return;
	return { status, url };
}
