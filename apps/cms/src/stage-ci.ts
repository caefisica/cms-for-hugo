import { Hono } from "hono";
import { createRemoteJWKSet, jwtVerify } from "jose";
import type { StageReport, Stages } from "./stages.js";

const ISSUER = "https://token.actions.githubusercontent.com";

export interface StageCiOptions {
	/** The address of this CMS, which the token must be issued for. */
	origin: string;
	/** The site's repository, as owner/name. */
	repo?: string;
	branch?: string;
}

function parseReport(value: unknown): StageReport | undefined {
	if (typeof value !== "object" || value === null) return;
	const { status, url, error } = value as Record<string, unknown>;
	if (status !== "building" && status !== "ready" && status !== "failed") return;
	if (error !== undefined && typeof error !== "string") return;
	if (status !== "ready") return { status, error };
	if (typeof url !== "string" || !URL.canParse(url) || new URL(url).protocol !== "https:") return;
	return { status, url };
}

/** The routes CI uses to read a stage's drafts and report its result. */
export function stageCiRoutes(stages: Stages, { origin, repo, branch }: StageCiOptions) {
	const signingKeys = createRemoteJWKSet(new URL(ISSUER + "/.well-known/jwks"));
	const app = new Hono().basePath("/admin/api/ci/stages");

	/** Only a workflow that the CMS started, on the site's own branch, may read drafts. */
	async function isSiteWorkflow(header = "") {
		const token = header.match(/^Bearer (.+)$/)?.[1];
		if (!token || !repo || !branch) return false;
		try {
			const { payload } = await jwtVerify(token, signingKeys, {
				issuer: ISSUER,
				audience: origin,
				algorithms: ["RS256"],
				requiredClaims: ["exp"],
			});
			return (
				String(payload.repository).toLowerCase() === repo.toLowerCase() &&
				payload.event_name === "repository_dispatch" &&
				payload.ref === "refs/heads/" + branch
			);
		} catch {
			return false;
		}
	}

	app.use("*", async (c, next) => {
		c.header("Cache-Control", "no-store");
		if (!(await isSiteWorkflow(c.req.header("Authorization")))) return c.text("Unauthorized", 401);
		await next();
	});

	app.get("/:id", (c) => {
		const plan = stages.plan(c.req.param("id"));
		return plan ? c.json(plan) : c.text("Unknown stage", 404);
	});

	app.get("/:id/files/:file", (c) => {
		const content = stages.content(c.req.param("id"), c.req.param("file"));
		return content === undefined ? c.text("Unknown file", 404) : c.body(content);
	});

	app.post("/:id", async (c) => {
		const report = parseReport(await c.req.json().catch(() => undefined));
		if (!report) return c.text("Invalid report", 400);
		return stages.report(c.req.param("id"), report) ? c.body(null, 204) : c.text("Unknown stage", 404);
	});

	app.post("/:id/forget", async (c) => {
		const ids = await c.req.json().catch(() => undefined);
		if (!Array.isArray(ids) || !ids.every((id) => typeof id === "string")) return c.text("Invalid list", 400);
		stages.forget(ids);
		return c.body(null, 204);
	});

	return app;
}
