/**
 * Builds one stage: the site at the commit the CMS knows, plus the chosen drafts.
 *
 * The site's repository can be public, and so can this log. Print no path, no draft text and no
 * output of a command that reads them. The CMS gets the output of a failed step instead.
 */
import { createHmac } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import type { WorkerFirst } from "./gate";

interface Plan {
	base: string;
	key: string;
	files: { path: string; id: string }[];
	expired: string[];
}

interface SiteConfig {
	name: string;
	account_id?: string;
	main?: string;
	assets?: { directory?: string; binding?: string; run_worker_first?: WorkerFirst };
	previews?: object;
	[setting: string]: unknown;
}

/** A failure whose detail may quote a draft, so only the CMS may see it. */
class StageError extends Error {
	constructor(
		message: string,
		readonly detail = "",
	) {
		super(message);
	}
}

const WRANGLER = "wrangler@4.176.0";
const CONFIG_FILE = ".cms-stage.json";
const ENTRY_FILE = ".cms-stage.ts";
const SAMPLED_PAGES = 20;
const PAGES_TIMEOUT = 5 * 60 * 1000;

const site = process.cwd();
const cms = setting("STAGE_CMS").replace(/\/$/, "");
const stage = setting("STAGE_ID");

function setting(name: string) {
	const value = process.env[name];
	if (!value) throw new Error(name + " is not set");
	return value;
}

function previewName(id: string) {
	return "cms-" + id;
}

async function run(step: string, command: string[], env: Record<string, string> = {}) {
	const child = Bun.spawn(command, { cwd: site, env: { ...process.env, ...env }, stdout: "pipe", stderr: "pipe" });
	const [stdout, stderr, code] = await Promise.all([
		new Response(child.stdout).text(),
		new Response(child.stderr).text(),
		child.exited,
	]);
	if (code !== 0) throw new StageError(step + " failed.", stdout + "\n" + stderr);
	return stdout;
}

/** GitHub's token proves to the CMS which repository and workflow is asking. It lasts a few minutes. */
async function identityToken() {
	const url = new URL(setting("ACTIONS_ID_TOKEN_REQUEST_URL"));
	url.searchParams.set("audience", cms);
	const response = await fetch(url, {
		headers: { Authorization: "Bearer " + setting("ACTIONS_ID_TOKEN_REQUEST_TOKEN") },
	});
	if (!response.ok) throw new StageError("GitHub did not issue an identity token.");
	return ((await response.json()) as { value: string }).value;
}

async function askCms(path: string, body?: unknown) {
	const response = await fetch(cms + "/admin/api/ci/stages/" + stage + path, {
		method: body === undefined ? "GET" : "POST",
		headers: { Authorization: "Bearer " + (await identityToken()), "Content-Type": "application/json" },
		body: body === undefined ? undefined : JSON.stringify(body),
	});
	if (!response.ok) throw new StageError("The CMS answered with status " + response.status + ".");
	return response;
}

async function readPlan() {
	const plan = (await (await askCms("")).json()) as Plan;
	console.log("::add-mask::" + plan.key);
	return plan;
}

async function checkOut(commit: string) {
	await run("Checking out the site", ["git", "checkout", "--detach", commit]);
}

async function addDrafts(files: Plan["files"]) {
	const content = join(site, "content");
	for (const { path, id } of files) {
		const target = resolve(site, path);
		if (relative(content, target).startsWith("..")) throw new StageError("A draft is outside content/.");
		await mkdir(dirname(target), { recursive: true });
		await writeFile(target, await (await askCms("/files/" + encodeURIComponent(id))).bytes());
	}

	// Hugo can take a page's date from Git. The commit stays on this runner.
	await run("Adding the drafts", ["git", "add", "--force", "content"]);
	const identity = ["-c", "user.name=CMS for Hugo", "-c", "user.email=cms-for-hugo@localhost"];
	await run("Adding the drafts", ["git", ...identity, "commit", "--allow-empty", "--no-verify", "-m", "stage drafts"]);
}

async function readConfig() {
	const file = setting("STAGE_CONFIG");
	const text = await Bun.file(join(site, file)).text();
	return (file.endsWith(".toml") ? Bun.TOML.parse(text) : Bun.JSONC.parse(text)) as SiteConfig;
}

async function siteAddress(config: SiteConfig) {
	const account = config.account_id ?? setting("CLOUDFLARE_ACCOUNT_ID");
	const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/workers/subdomain`, {
		headers: { Authorization: "Bearer " + setting("CLOUDFLARE_API_TOKEN") },
	});
	if (!response.ok) throw new StageError("Cloudflare did not return the account's workers.dev name.");
	const { result } = (await response.json()) as { result: { subdomain: string } };
	return `https://${previewName(stage)}-${config.name}.${result.subdomain}.workers.dev/`;
}

/** The site's own configuration, with the gate as its Worker and every request sent to the gate first. */
async function writeGatedConfig(config: SiteConfig) {
	const { main, assets } = config;
	const gateModule = JSON.stringify(join(import.meta.dir, "gate.ts"));
	const siteModule = main && JSON.stringify("./" + relative(site, resolve(site, main)));
	const workerFirst = JSON.stringify(assets?.run_worker_first ?? false);
	const entry = siteModule
		? `import { gate } from ${gateModule};
import site from ${siteModule};
export * from ${siteModule};
export default gate(site, ${workerFirst});
`
		: `import { gate } from ${gateModule};
export default gate(undefined, ${workerFirst});
`;

	const gated = {
		...config,
		main: ENTRY_FILE,
		assets: { directory: "./public", ...assets, binding: "ASSETS", run_worker_first: true },
		previews: config.previews ?? {},
	};
	if (assets?.binding && assets.binding !== "ASSETS")
		throw new StageError("Name the site's assets binding ASSETS to stage it.");
	await writeFile(join(site, ENTRY_FILE), entry);
	await writeFile(join(site, CONFIG_FILE), JSON.stringify(gated));
}

async function deploy(key: string) {
	const secrets = join(setting("RUNNER_TEMP"), "cms-stage-secrets.json");
	await writeFile(secrets, JSON.stringify({ STAGE_KEY: key }), { mode: 0o600 });
	const options = ["--config", CONFIG_FILE, "--name", previewName(stage), "--secrets-file", secrets];
	try {
		await run("Deploying the stage", ["bunx", WRANGLER, "preview", ...options]);
	} finally {
		await rm(secrets);
	}
}

/** A gate that answers strangers would publish the drafts, so check it before anyone gets the address. */
async function assertPrivate(url: string) {
	for (let attempt = 0; attempt < 30; attempt++) {
		const response = await fetch(url, { redirect: "manual" }).catch(() => undefined);
		if (response?.status === 401) return;
		if (response?.ok) throw new StageError("The staging site is not private.");
		await Bun.sleep(2000);
	}
	throw new StageError("The staging site did not start.");
}

/** The addresses of a few built pages, spread over the whole site. */
async function samplePages(url: string, config: SiteConfig) {
	const output = join(site, config.assets?.directory ?? "public");
	const files = await Array.fromAsync(new Bun.Glob("**/index.html").scan(output));
	const step = Math.max(1, Math.floor(files.length / SAMPLED_PAGES));
	return files
		.sort()
		.filter((_, index) => index % step === 0)
		.map((file) => new URL(file.slice(0, -"index.html".length), url).href);
}

/** The gate's cookie, valid for as long as this job can run. */
function stageCookie(key: string) {
	const expires = String(Date.now() + 60 * 60 * 1000);
	return `__Host-cms-stage=${expires}.${createHmac("sha256", key).update(expires).digest("hex")}`;
}

/**
 * Cloudflare answers 404 for some new files for a few minutes after a deploy, and a page can come and go
 * meanwhile. Wait until every sampled page answers several times in a row.
 */
async function waitForPages(pages: string[], key: string) {
	const headers = { Cookie: stageCookie(key) };
	const isServed = async (page: string) => {
		const response = await fetch(page, { headers, redirect: "manual" }).catch(() => undefined);
		await response?.body?.cancel();
		return response !== undefined && response.status !== 404 && response.status < 500;
	};

	const started = Date.now();
	let completeRounds = 0;
	while (Date.now() - started < PAGES_TIMEOUT) {
		const served = await Promise.all(pages.map(isServed));
		completeRounds = served.every(Boolean) ? completeRounds + 1 : 0;
		if (completeRounds === 3) {
			console.log(`Every sampled page answers after ${Math.round((Date.now() - started) / 1000)} s`);
			return;
		}
		await Bun.sleep(3000);
	}
	console.log("::warning::Some pages of the stage still do not answer.");
}

async function deletePreview(id: string) {
	const options = ["--config", CONFIG_FILE, "--name", previewName(id), "--skip-confirmation"];
	await run("Deleting a stage", ["bunx", WRANGLER, "preview", "delete", ...options]);
}

async function deleteExpired(ids: string[]) {
	const deleted: string[] = [];
	for (const id of ids) {
		try {
			await deletePreview(id);
			deleted.push(id);
		} catch {
			console.log("::warning::An expired stage could not be deleted. The next stage tries again.");
		}
	}
	if (deleted.length) await askCms("/forget", deleted);
}

async function buildStage() {
	const plan = await readPlan();
	await askCms("", { status: "building" });

	await checkOut(plan.base);
	await addDrafts(plan.files);
	console.log("Added the drafts to the site");

	const config = await readConfig();
	const url = await siteAddress(config);
	await run("Building the site", ["bash", "-euo", "pipefail", "-c", setting("STAGE_BUILD")], { HUGO_BASEURL: url });
	console.log("Built the site");

	await writeGatedConfig(config);
	await deploy(plan.key);
	try {
		await assertPrivate(url);
	} catch (error) {
		await deletePreview(stage);
		throw error;
	}
	console.log("Deployed the stage");
	await waitForPages(await samplePages(url, config), plan.key);
	await askCms("", { status: "ready", url });

	await deleteExpired(plan.expired);
}

try {
	await buildStage();
} catch (error) {
	const known = error instanceof StageError;
	const message = known ? error.message : "The staging build stopped unexpectedly.";
	console.log("::error::" + message + " Read the details in the CMS.");
	const detail = known ? error.detail : String(error);
	await askCms("", { status: "failed", error: (message + "\n" + detail).trim() }).catch(() => {});
	process.exitCode = 1;
}
