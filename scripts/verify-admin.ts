import { cpSync, mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { createCmsApp } from "../apps/cms/src/app";
import { createNodeCmsStore } from "../apps/cms/src/node-store";

const site = mkdtempSync(join(tmpdir(), "verify-editor-"));
cpSync("fixtures/basic-site", site, { recursive: true });
const secret = crypto.randomUUID();
const server = Bun.serve({
	hostname: "127.0.0.1",
	port: 0,
	fetch: (request) => app.fetch(request),
});
const origin = "http://localhost:" + server.port;
const databasePath = join(site, "editor.sqlite");
let app = createCmsApp({
	databasePath,
	hugoSiteDir: site,
	access: { origin, secret },
});

const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
try {
	const context = await browser.newContext();
	const page = await context.newPage();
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
	const follow = (name: string) => page.getByRole("link", { name, exact: true }).click();
	const chooseInAccount = async (name: string) => {
		await page.getByRole("button", { name: /^Account: / }).click();
		await click(name);
	};
	const pages = () => page.request.get(origin + "/admin/api/pages");
	const background = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);

	const spanish = await browser.newContext({ locale: "es-PE" });
	const spanishPage = await spanish.newPage();
	await spanishPage.goto(origin + "/admin/");
	await spanishPage.getByRole("heading", { name: "Crea tu llave de acceso" }).waitFor({ timeout: 6000 });
	await spanish.close();

	await page.goto(origin + "/admin/");
	assert.equal((await pages()).status(), 401);
	await page.getByLabel("Setup code").fill("wrong");
	await click("Create passkey");
	await page.getByRole("alert").waitFor();
	await page.getByLabel("Setup code").fill(secret);
	await click("Create passkey");

	await click("New page");
	await page.getByLabel("Title", { exact: true }).fill("My article");
	await page.getByLabel("Path inside").fill("posts/test/index.md");
	await click("Create draft");

	await click("Text");
	await page.getByLabel("Page title").fill("My article revised");
	await page.getByLabel("Article body").click();
	await page.keyboard.press("Control+End");
	await page.keyboard.insertText("Hello Hugo");
	await page.keyboard.press("Control+a");
	await click("Bold");
	await click("Source");
	await page.getByLabel("Markdown source").getByText("**Hello Hugo**", { exact: true }).first().waitFor();
	await click("Save draft");
	await page.getByRole("status").filter({ hasText: "Draft saved" }).waitFor();

	const sitePage = page.frameLocator(`iframe[title="Page on the site"]`);
	await click("Page");
	await sitePage.locator("strong", { hasText: "Hello Hugo" }).waitFor();
	await click("Add text at the end");
	await sitePage.locator(".cm-focused").waitFor();
	await page.keyboard.type("## A heading");
	await page.keyboard.press("Escape");
	await sitePage.getByRole("heading", { name: "A heading" }).waitFor();
	await click("Text");
	await page.getByLabel("Article body").click();
	await page.keyboard.press("Control+End");
	await page.keyboard.insertText("\n\n");
	await page.keyboard.type("/quo");
	await page.getByRole("option", { name: "Quote" }).waitFor();
	await page.keyboard.press("Enter");
	await page.keyboard.type("A quote");
	await click("Insert media");
	await page
		.locator("article section input[type=file]")
		.first()
		.setInputFiles({ name: "note.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
	await click("Insert");

	// The text stays open for writing while an autosave runs.
	await page.route("**/admin/api/pages/*", async (route) => {
		if (route.request().method() === "PUT") await Bun.sleep(500);
		await route.continue();
	});
	await page.getByLabel("Article body").getByText("note", { exact: true }).waitFor();
	await page.getByLabel("Article body").click();
	await page.keyboard.press("Control+End");
	await page.waitForRequest((request) => request.method() === "PUT", { timeout: 12000 });
	await page.keyboard.insertText("\n\nTyped during a save");
	await page.getByRole("status").filter({ hasText: "Draft saved" }).waitFor({ timeout: 12000 });
	await page.unroute("**/admin/api/pages/*");
	await click("Page");
	await sitePage.locator("blockquote", { hasText: /^\s*A quote\s*$/ }).click();
	await page.keyboard.press("End");
	await page.keyboard.type(" from the page");
	await sitePage.getByRole("textbox", { name: "Title" }).click();
	await page.keyboard.press("End");
	await page.keyboard.type(" twice");
	await click("Save draft");
	await page.getByRole("status").filter({ hasText: "Draft saved" }).waitFor();
	await click("Source");
	await page.getByLabel("Markdown source").waitFor();
	const lines = await page.getByLabel("Markdown source").locator(".cm-line").allInnerTexts();
	const onPage = lines.map((line) => line.trim()).join("\n");
	assert.match(onPage, /title: "?My article revised twice"?\n/);
	assert.match(
		onPage,
		/\n\*\*Hello Hugo\*\*\n\n## A heading\n\n> A quote from the page\n\n\[note\]\(note\.txt\)\n\nTyped during a save/,
	);

	await click("Text");
	await page.reload();
	await page.getByLabel("Article body").waitFor();

	await page.getByText(/^Revision history/).click();
	await page.getByRole("list", { name: "Revision history" }).getByRole("button").first().click();
	await page.getByRole("dialog", { name: "What restoring this version changes" }).locator("ins, del").first().waitFor();
	await click("Cancel");
	await follow("Back to pages");
	const articleLink = page.getByRole("link", { name: /My article revised/ });
	await articleLink.waitFor();
	const requests: string[] = [];
	page.on("request", (request) => {
		// The live page is read again on purpose, because the site can change at any time.
		const saved = request.url().includes("/api/pages/") && !request.url().endsWith("/site");
		if (request.method() === "GET" && saved) requests.push(request.url());
	});

	await articleLink.click();
	await page.getByLabel("Article body").waitFor();
	await page.goBack();
	await articleLink.waitFor();
	await page.goForward();
	await page.getByLabel("Article body").waitFor();
	assert.deepEqual(requests, []);
	await follow("Back to pages");
	await page.getByLabel("Select My article revised").check();
	await click("Publish selected");
	await page.getByRole("dialog").getByText("This page is new on the site.").waitFor();
	await click("Publish");
	await page.getByText("Updated 1 page").first().waitFor();
	assert(existsSync(join(site, "content/posts/test/note.txt")));
	await page.getByRole("link", { name: /My article revised/ }).waitFor();
	await page.setViewportSize({ width: 375, height: 740 });
	assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
	await page.setViewportSize({ width: 1280, height: 800 });

	await client.send("WebAuthn.removeVirtualAuthenticator", device);
	const backup = await client.send("WebAuthn.addVirtualAuthenticator", { options });
	await chooseInAccount("Add passkey");
	await page.getByRole("status").filter({ hasText: "Passkey added" }).waitFor();

	await chooseInAccount("Sign out");
	await page.getByText("Sign in with a passkey").waitFor();
	assert.equal((await pages()).status(), 401);
	await click("Sign in with a passkey");
	await page.getByRole("link", { name: /My article revised/ }).waitFor();
	assert.equal((await pages()).status(), 200);
	await follow("Team");
	await page.getByLabel("Editor name").fill("Sam");
	await click("Invite editor");
	const invitation = await page.locator("code").innerText();
	await chooseInAccount("Sign out");

	async function createPasskey() {
		await click("Create passkey");
		await follow("Team");
		await page.getByText("Account recovery").waitFor();
	}

	// The link differs from the current address only after the #, so it needs a page that starts over.
	await page.goto("about:blank");
	await page.goto(invitation);
	await createPasskey();
	assert(!page.url().includes("#"));
	assert.equal(await page.getByLabel("Editor name").count(), 0);
	await click("Generate recovery code");
	const recovery = await page.locator("code").innerText();
	await chooseInAccount("Sign out");
	await client.send("WebAuthn.removeVirtualAuthenticator", backup);
	await client.send("WebAuthn.addVirtualAuthenticator", { options });
	await click("Use invitation or recovery code");
	await page.getByLabel("Invitation or recovery code").fill(recovery);
	await createPasskey();
	assert.equal((await pages()).status(), 200);
	const store = createNodeCmsStore(databasePath);
	const path = "content/incoming.md";
	const original = store.create(path, "Original", true);
	store.save(original, "Local", []);
	const secondTab = await context.newPage();
	secondTab.setDefaultTimeout(6000);
	await secondTab.goto(origin + "/admin/pages/" + original.id);
	const source = secondTab.getByLabel("Markdown source");
	await source.getByText("Local").waitFor();
	await source.click();
	await secondTab.keyboard.press("Control+End");
	await secondTab.keyboard.insertText(" edits");
	store.sync("fixture", undefined, "incoming", new Map([[path, "Incoming " + "x".repeat(500)]]));
	await page.goto(origin + "/admin/pages/" + original.id);
	await page.setViewportSize({ width: 320, height: 740 });
	await click("Review Git changes");
	const review = page.getByRole("dialog", { name: "Review Git changes" });
	await review.getByText("Original", { exact: true }).waitFor();
	await review.getByText("Local", { exact: true }).waitFor();
	assert(await review.evaluate((element) => element.scrollWidth <= element.clientWidth));
	await click("Use Git version");
	await review.waitFor({ state: "hidden" });
	assert.equal(store.page(original.id)?.live, store.page(original.id)?.draft);
	await secondTab.getByRole("button", { name: "Save draft" }).click();
	await secondTab.getByText("Draft changed. Reload before saving.").waitFor();
	await source.getByText("Local edits").waitFor();
	await secondTab.close();
	await page.setViewportSize({ width: 1280, height: 800 });

	for (const [name, semester] of [
		["first", "2025-1"],
		["second", "2025-1"],
		["third", "2025-2"],
	]) {
		const source = `---\ntitle: ${name}\nsemester: "${semester}"\ndate: 2025-04-01\nlayout: course\n---\n`;
		store.create(`content/courses/${name}/index.md`, source, true);
	}
	const course = store.list().find((item) => item.path.includes("courses/third"))!;
	await page.goto(origin + "/admin/pages/" + course.id);
	await page.getByLabel("Semester").fill("2025-1");
	await page.getByLabel("Date").fill("2026-08-15");
	await click("Save draft");
	await page.getByRole("status").filter({ hasText: "Draft saved" }).waitFor();
	assert.equal(
		store.version(course.id, store.page(course.id)!.draft)!.source,
		'---\ntitle: third\nsemester: "2025-1"\ndate: 2026-08-15\nlayout: course\n---\n',
	);
	assert.equal(await page.getByLabel("Article body").count(), 0);
	await click("See changes");
	await page.locator("dialog del", { hasText: "2025-2" }).waitFor();
	await page.locator("dialog ins", { hasText: "2025-1" }).waitFor();
	await click("Close");

	await follow("Back to pages");
	const light = await background();
	await chooseInAccount("Dark");
	assert.notEqual(await background(), light);
	await page.keyboard.press("Escape");
	await chooseInAccount("Light");
	assert.equal(await background(), light);
	await page.keyboard.press("Escape");
	await chooseInAccount("Español");
	await click("Nueva página");
	await page.getByLabel("Tipo").selectOption({ label: "Otro" });
	await page.getByLabel("Título", { exact: true }).fill("Repetida");
	await page.getByLabel("Ruta dentro de").fill("incoming.md");
	await click("Crear borrador");
	await page.getByText("Ya existe una página con esa dirección.").waitFor();
	await click("Cancelar");
	await page.getByRole("button", { name: /^Cuenta: / }).click();
	await click("English");

	await click("New page");
	await page.getByLabel("Kind").selectOption({ label: "Course in courses" });
	await page.getByLabel("Title", { exact: true }).fill("Física IV");
	await click("Create draft");
	await page.getByLabel("Semester").waitFor();
	const created = store.list().find((item) => item.path === "content/courses/fisica-iv/index.md")!;
	assert.match(
		store.version(created.id, created.draft)!.source,
		/^---\ntitle: "Física IV"\ndate: \d{4}-\d\d-\d\d\nlayout: "course"\n---\n\n$/,
	);

	await page.getByLabel("Semester").fill("2026-1");
	page.once("dialog", (dialog) => dialog.accept());
	await click("More actions");
	await click("Delete draft");
	await page.getByRole("button", { name: "New page" }).waitFor();
	assert.equal(await page.getByRole("link", { name: /Física IV/ }).count(), 0);
	assert.equal(store.page(created.id), undefined);

	const shortcodes = '{{< note "Tip" >}}\nUse a *pencil*.\n{{< /note >}}\n\n{{< pdf "handout.pdf" >}}\n';
	store.create("content/notes.md", shortcodes, true);
	const lesson = store.create("content/lesson.md", "---\ntitle: Lesson\n---\nFirst.\n\nLast.\n", true);
	await page.goto(origin + "/admin/pages/" + lesson.id);
	await page.getByLabel("Article body").getByText("First.").click();
	await click("Insert block");
	await page.getByRole("button", { name: /^Note/ }).click();
	await page.getByLabel("Value").fill("Rule");
	await page.getByLabel("Text inside").fill("Read twice.");
	await click("Insert");
	await page.getByLabel("Article body").getByText('{{< note "Rule" >}}').click();
	await click("Edit note");
	await page.getByLabel("Value").fill('The "rule"');
	await click("Update");
	await click("Save draft");
	await page.getByRole("status").filter({ hasText: "Draft saved" }).waitFor();
	assert.equal(
		store.version(lesson.id, store.page(lesson.id)!.draft)!.source,
		'---\ntitle: Lesson\n---\nFirst.\n\n{{< note "The \\"rule\\"" >}}\nRead twice.\n{{< /note >}}\n\nLast.\n',
	);

	await page.getByLabel("Article body").getByText("Last.").click();
	await click("Insert block");
	await page.getByRole("button", { name: /^Pdf/i }).click();
	await page
		.getByLabel("Or upload a file to this page")
		.setInputFiles({ name: "lesson.pdf", mimeType: "application/pdf", buffer: Buffer.from("lesson") });
	await page.waitForFunction(() => document.querySelector<HTMLInputElement>("dialog input")?.value === "lesson.pdf");
	await click("Insert");
	await click("Save draft");
	await page.getByRole("status").filter({ hasText: "Draft saved" }).waitFor();
	const withFile = store.version(lesson.id, store.page(lesson.id)!.draft)!;
	assert.match(withFile.source, /\nLast\.\n\n\{\{< pdf "lesson\.pdf" >\}\}\n$/);
	assert.deepEqual(
		withFile.attachments.map((id) => store.filename(id)),
		["lesson.pdf"],
	);

	const linkTo = async (typed: string) => {
		await page.getByLabel("Page or web address").fill(typed);
		await page.keyboard.press("Enter");
	};
	await page.getByLabel("Article body").getByText("First.").dblclick({ position: { x: 8, y: 10 } });
	await click("Link");
	await linkTo("incoming");
	await page.keyboard.press("Control+End");
	await page.keyboard.press("Control+k");
	await linkTo("example.org/a_(b)");
	await click("Save draft");
	await page.getByRole("status").filter({ hasText: "Draft saved" }).waitFor();
	const linked = store.version(lesson.id, store.page(lesson.id)!.draft)!.source;
	assert.match(linked, /\n\[First\]\(\{\{< relref "\/incoming" >\}\}\)\.\n/);
	assert.match(linked, /\[example\.org\/a_\(b\)\]\(https:\/\/example\.org\/a_%28b%29\)\s*$/);

	const restoredPath = join(site, "restored.sqlite");
	store.db.prepare("VACUUM INTO ?").run(restoredPath);
	const restored = createNodeCmsStore(restoredPath);
	assert.deepEqual(restored.list(), store.list());
	assert.deepEqual(restored.history(original.id), store.history(original.id));
	const upload = store.db.prepare("SELECT id FROM uploads LIMIT 1").get() as { id: string };
	assert.deepEqual(restored.resource(upload.id), store.resource(upload.id));
	restored.db.exec("DELETE FROM sessions; DELETE FROM logins; DELETE FROM challenges; DELETE FROM registrations;");
	app = createCmsApp({ databasePath: restoredPath, hugoSiteDir: site, access: { origin, secret } });
	assert.equal((await pages()).status(), 401);
	await page.goto(origin + "/admin/pages");
	await click("Sign in with a passkey");
	await page.getByRole("link", { name: /My article revised/ }).waitFor();
	assert.equal((await pages()).status(), 200);
	console.log("Stale-tab protection, isolated SQLite restore, media and restored passkey login passed");
	console.log("Editorial workflows, passkeys, invitation, recovery and mobile layout passed");
} finally {
	await browser.close();
	server.stop(true);
	rmSync(site, { recursive: true, force: true });
}
