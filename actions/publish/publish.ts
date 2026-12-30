/** Deploys the built site, waits until visitors get it and tells the CMS. */
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ActionError, askCms, outputFolder, readConfig, setting, site } from "../common";

/** Holds the commit that the site was built from. */
const VERSION_FILE = "cms-version.txt";
const LIVE_TIMEOUT = 5 * 60 * 1000;

async function deploy() {
	const command = ["bash", "-euo", "pipefail", "-c", setting("PUBLISH_DEPLOY")];
	const child = Bun.spawn(command, { cwd: site, stdout: "inherit", stderr: "inherit" });
	if ((await child.exited) !== 0) throw new ActionError("Deploying the site failed.");
}

/** For a moment after a deploy, Cloudflare can answer with either version. */
async function waitUntilLive(commit: string) {
	const address = new URL(VERSION_FILE, setting("PUBLISH_URL"));
	const started = Date.now();
	let currentRounds = 0;
	while (Date.now() - started < LIVE_TIMEOUT) {
		address.searchParams.set("check", String(Date.now()));
		const response = await fetch(address, { cache: "no-store" }).catch(() => undefined);
		const served = response?.ok ? (await response.text()).trim() : undefined;

		currentRounds = served === commit ? currentRounds + 1 : 0;
		if (currentRounds === 3) return;
		await Bun.sleep(3000);
	}
	throw new ActionError("The site was deployed, but it still shows an earlier version.");
}

async function publish() {
	if (setting("PUBLISH_STATUS") !== "success")
		throw new ActionError("The site was not deployed, because an earlier step failed.");

	const commit = setting("GITHUB_SHA");
	await writeFile(join(outputFolder(await readConfig()), VERSION_FILE), commit + "\n");
	await deploy();
	await waitUntilLive(commit);
	console.log("The site shows commit " + commit);
}

/** The site must not depend on the CMS, so a CMS that does not answer never fails a deploy. */
async function report(status: "live" | "failed") {
	try {
		await askCms("deployments", { status });
	} catch (error) {
		console.log("::warning::The CMS did not get the result. " + String(error));
	}
}

try {
	await publish();
	await report("live");
} catch (error) {
	console.log("::error::" + (error instanceof Error ? error.message : String(error)));
	await report("failed");
	process.exitCode = 1;
}
