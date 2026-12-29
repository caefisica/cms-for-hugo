import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createCmsApp } from "../apps/cms/src/app";

const secret = crypto.randomUUID();
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	fetch: (request) => app.fetch(request),
});
const origin = "http://localhost:" + server.port;
const app = createCmsApp({
	databasePath: ":memory:",
	hugoSiteDir: "fixtures/basic-site",
	access: { origin, secret },
});

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
try {
	const page = await browser.newPage();
	page.setDefaultTimeout(6000);
	const client = await page.context().newCDPSession(page);
	await client.send("WebAuthn.enable");
	const options = {
		protocol: "ctap2" as const,
		transport: "internal" as const,
		hasResidentKey: true,
		hasUserVerification: true,
		isUserVerified: true,
		automaticPresenceSimulation: true,
	};
	const device = await client.send("WebAuthn.addVirtualAuthenticator", { options });
	const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
	const pages = () => page.request.get(origin + "/admin/api/pages");

	await page.goto(origin + "/admin/");
	assert.equal((await pages()).status(), 401);
	await page.getByLabel("Setup code").fill("wrong");
	await click("Create passkey");
	await page.getByRole("alert").waitFor();
	await page.getByLabel("Setup code").fill(secret);
	await click("Create passkey");

	await click("New page");
	await page.getByLabel("Title", { exact: true }).fill("My article");
	await page.getByLabel("Path inside").fill("articles/test.md");
	await click("Create draft");

	await page.getByLabel("Page title").fill("My article revised");
	await page.getByLabel("Article body").click();
	await page.keyboard.press("Control+End");
	await page.keyboard.insertText("Hello Hugo");
	await page.keyboard.press("Control+a");
	await click("Bold");
	await click("Source");
	await page.getByLabel("Markdown source").getByText("**Hello Hugo**", { exact: false }).first().waitFor();
	await click("Save draft");
	await page.getByRole("status").filter({ hasText: "Draft saved" }).waitFor();

	await click("← Pages");
	await page.getByRole("button", { name: /My article revised/ }).waitFor();
	await page.setViewportSize({ width: 375, height: 740 });
	assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
	await page.setViewportSize({ width: 1280, height: 800 });

	await client.send("WebAuthn.removeVirtualAuthenticator", device);
	await client.send("WebAuthn.addVirtualAuthenticator", { options });
	await click("Add passkey");
	await page.getByRole("status").filter({ hasText: "Passkey added" }).waitFor();

	await click("Sign out");
	await page.getByText("Sign in with a passkey").waitFor();
	assert.equal((await pages()).status(), 401);
	await click("Sign in with a passkey");
	await page.getByRole("button", { name: /My article revised/ }).waitFor();
	assert.equal((await pages()).status(), 200);
	console.log("Passkeys, session access, draft editing and mobile layout passed");
} finally {
	await browser.close();
	server.stop(true);
}
