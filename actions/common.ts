/** What both actions need: their settings, the site's configuration and a way to talk to the CMS. */
import { join } from "node:path";
import type { WorkerFirst } from "./stage/gate";

export interface SiteConfig {
	name: string;
	account_id?: string;
	main?: string;
	assets?: { directory?: string; binding?: string; run_worker_first?: WorkerFirst };
	previews?: object;
	[setting: string]: unknown;
}

/** A failure whose detail may quote a draft, so it must stay out of the log. */
export class ActionError extends Error {
	constructor(
		message: string,
		readonly detail = "",
	) {
		super(message);
	}
}

export const site = process.cwd();

export function setting(name: string) {
	const value = process.env[name];
	if (!value) throw new Error(name + " is not set");
	return value;
}

export async function readConfig() {
	const file = setting("SITE_CONFIG");
	const text = await Bun.file(join(site, file)).text();
	return (file.endsWith(".toml") ? Bun.TOML.parse(text) : Bun.JSONC.parse(text)) as SiteConfig;
}

/** The folder that Hugo writes the site to. */
export function outputFolder(config: SiteConfig) {
	return join(site, config.assets?.directory ?? "public");
}

export async function askCms(path: string, body?: unknown) {
	const cms = setting("CMS_ORIGIN").replace(/\/$/, "");
	const response = await fetch(cms + "/admin/api/ci/" + path, {
		method: body === undefined ? "GET" : "POST",
		headers: { Authorization: "Bearer " + (await identityToken(cms)), "Content-Type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	if (!response.ok) throw new ActionError("The CMS answered with status " + response.status + ".");
	return response;
}

/** GitHub's token proves to the CMS which repository and workflow is asking. It lasts a few minutes. */
async function identityToken(audience: string) {
	const url = new URL(setting("ACTIONS_ID_TOKEN_REQUEST_URL"));
	url.searchParams.set("audience", audience);
	const response = await fetch(url, {
		headers: { Authorization: "Bearer " + setting("ACTIONS_ID_TOKEN_REQUEST_TOKEN") },
	});
	if (!response.ok) throw new ActionError("GitHub did not issue an identity token.");
	return ((await response.json()) as { value: string }).value;
}
