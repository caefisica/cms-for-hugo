import { beforeEach, expect, test } from "bun:test";
import { createCmsApi } from "../src/api";
import { protectAdmin } from "../src/auth";
import type { ExternalAccount, LoginProvider } from "../src/login-providers";
import { createNodeCmsStore } from "../src/node-store";

const ORIGIN = "https://cms.example.com";

const ana: ExternalAccount = { subject: "1", label: "ana" };
const luis: ExternalAccount = { subject: "2", label: "luis" };

let cms: ReturnType<typeof startCms>;

beforeEach(() => {
	cms = startCms();
});

/** A CMS where the code that a provider sends back is the subject of one of these people. */
function startCms() {
	const store = createNodeCmsStore(":memory:");
	let whileAnswering = () => {};

	const provider: LoginProvider = {
		authorizeUrl: ({ callback, state }) => `${callback}?state=${state}`,
		identify: async ({ code }) => {
			whileAnswering();
			return [ana, luis].find(({ subject }) => subject === code);
		},
	};
	const app = protectAdmin(createCmsApi(store, { githubLogin: true }), store.db, {
		origin: ORIGIN,
		providers: { github: provider, google: provider },
	});

	// Someone has set up the CMS with a passkey.
	store.db.exec("INSERT INTO passkeys VALUES ('key','',0); INSERT INTO member_keys VALUES ('key','admin')");

	return {
		store,
		/** Runs before the provider names the person. */
		beforeAnswer: (work: () => void) => (whileAnswering = work),
		browser: () => openBrowser((request) => app.request(request)),
	};
}

/** Keeps cookies between requests, as one person's browser does. */
function openBrowser(send: (request: Request) => Response | Promise<Response>) {
	const cookies = new Map<string, string>();

	async function visit(url: string, method = "GET", body?: object) {
		const response = await send(
			new Request(new URL(url, ORIGIN), {
				method,
				headers: { Origin: ORIGIN, Cookie: [...cookies].map((pair) => pair.join("=")).join("; ") },
				body: body && JSON.stringify(body),
			}),
		);
		for (const line of response.headers.getSetCookie()) {
			const [, name, value] = line.match(/^([^=]+)=([^;]*)/)!;
			cookies.set(name!, value!);
		}
		return response;
	}

	async function leave(provider: string, secret?: string) {
		const response = await visit("/admin/api/logins/" + provider, "POST", { secret });
		return response.ok ? ((await response.json()) as { data: string }).data : undefined;
	}

	return {
		visit,
		leave,
		/** Goes to the provider and comes back. Returns the address where the person ends up. */
		async signIn(provider: string, person: ExternalAccount, secret?: string) {
			const back = await visit(`${await leave(provider, secret)}&code=${person.subject}`);
			return back.headers.get("Location");
		},
		async session() {
			const { data } = (await (await visit("/admin/api/session")).json()) as { data: { signedIn: boolean } };
			return data.signedIn;
		},
		async team(body: object) {
			return ((await (await visit("/admin/api/team", "POST", body)).json()) as { data: string }).data;
		},
	};
}

type Browser = ReturnType<typeof openBrowser>;

/** Signs in as the administrator with a session of their own. */
async function administrator() {
	const browser = cms.browser();
	const code = "setup-for-test";
	const digest = new Bun.CryptoHasher("sha256").update(code).digest("hex");
	cms.store.db.prepare("INSERT OR REPLACE INTO grants VALUES (?,'admin',?)").run(digest, Date.now() + 1000);
	expect(await browser.signIn("google", luis, code)).toBe("/admin/");
	return browser;
}

async function invited(admin: Browser, name = "Ana") {
	return admin.team({ action: "invite", name });
}

test("an account that nobody connected cannot sign in", async () => {
	const stranger = cms.browser();
	expect(await stranger.signIn("github", ana)).toBe("/admin/#login=unknown");
	expect(await stranger.session()).toBe(false);
});

test("an invitation connects the account, which signs the editor in from then on", async () => {
	const code = await invited(await administrator());
	const first = cms.browser();
	expect(await first.signIn("github", ana, code)).toBe("/admin/");
	expect(await first.session()).toBe(true);

	const later = cms.browser();
	expect(await later.signIn("github", ana)).toBe("/admin/");
	expect(await later.session()).toBe(true);

	const profile = (await (await later.visit("/admin/api/profile")).json()) as { data: object };
	expect(profile.data).toMatchObject({ name: "Ana", login: "ana", github: 1, canLink: false });
});

test("an invitation works once", async () => {
	const code = await invited(await administrator());
	await cms.browser().signIn("github", ana, code);
	expect(await cms.browser().leave("google", code)).toBeUndefined();
});

test("the answer counts only in the browser that asked", async () => {
	const code = await invited(await administrator());
	const address = await cms.browser().leave("github", code);

	const other = cms.browser();
	const back = await other.visit(`${address}&code=${ana.subject}`);
	expect(back.headers.get("Location")).toBe("/admin/#login=expired");
	expect(await other.session()).toBe(false);
});

test("an account belongs to one person", async () => {
	const admin = await administrator();
	await cms.browser().signIn("github", ana, await invited(admin));

	expect(await admin.signIn("github", ana)).toBe("/admin/team#login=taken");
	expect(await cms.browser().signIn("github", ana, await invited(admin, "Rosa"))).toBe("/admin/#login=taken");
});

test("someone removed while the provider answers stays out", async () => {
	const admin = await administrator();
	const code = await invited(admin);
	const { id } = cms.store.db.prepare("SELECT id FROM members WHERE name='Ana'").get() as { id: string };
	const editor = cms.browser();
	const address = await editor.leave("github", code);

	cms.beforeAnswer(() => cms.store.db.prepare("DELETE FROM grants WHERE member=?").run(id));
	const back = await editor.visit(`${address}&code=${ana.subject}`);
	expect(back.headers.get("Location")).toBe("/admin/#login=expired");
	expect(await editor.session()).toBe(false);
});

test("a recovery code replaces the accounts and sessions from before", async () => {
	const admin = await administrator();
	const lost = cms.browser();
	await lost.signIn("github", ana, await invited(admin));
	const recovery = await lost.team({ action: "recovery" });

	expect(await cms.browser().signIn("google", ana, recovery)).toBe("/admin/");
	expect(await lost.session()).toBe(false);
	expect(await cms.browser().signIn("github", ana)).toBe("/admin/#login=unknown");
});

test("the only way to sign in cannot be disconnected", async () => {
	const admin = await administrator();
	const editor = cms.browser();
	await editor.signIn("github", ana, await invited(admin));
	expect((await editor.visit("/admin/api/logins/github", "DELETE")).status).toBe(409);

	expect(await editor.signIn("google", ana)).toBe("/admin/team");
	expect((await editor.visit("/admin/api/logins/github", "DELETE")).status).toBe(200);
	expect(await cms.browser().signIn("github", ana)).toBe("/admin/#login=unknown");
	expect(await cms.browser().signIn("google", ana)).toBe("/admin/");
});
