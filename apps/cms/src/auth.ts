import { accounts, type Refusal } from "./accounts.js";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Hono, type Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	verifyAuthenticationResponse,
	verifyRegistrationResponse,
	type AuthenticationResponseJSON,
	type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import type { LoginProviders, ProviderName } from "./login-providers.js";
import { requestFields } from "./request-fields.js";
import type { SqlDatabase } from "./store.js";

type Key = { id: string; public_key: string; counter: number };
type Ticket = { challenge: string; action: string; first_key: number };

const SESSION_SECONDS = 12 * 60 * 60;
const HANDSHAKE_SECONDS = 10 * 60;

function hash(value: string) {
	return createHash("sha256").update(value).digest();
}

/** What the API learns about a request that passed the sign-in check. */
export type Signed = { Bindings: { member?: string } };

export interface AccessOptions {
	/** The address of this CMS. Passkeys and sign-in callbacks belong to it. */
	origin: string;
	/** The code that creates the first passkey. */
	secret?: string;
	/** Where people can sign in besides their passkeys. */
	providers?: LoginProviders;
}

export function protectAdmin(
	api: Hono<Signed>,
	db: SqlDatabase,
	{ origin, secret: setupSecret, providers = {} }: AccessOptions,
) {
	const app = new Hono();
	const rpID = new URL(origin).hostname;
	const secure = origin.startsWith("https:");
	const prefix = secure ? "__Host-" : "";
	const session = prefix + "cms-session";
	const ceremony = prefix + "cms-challenge";
	const departure = prefix + "cms-departure";
	const cookie = { httpOnly: true, secure, sameSite: "Strict" as const, path: "/" };
	const denied = () =>
		Response.json(
			{ error: { code: "UNAUTHENTICATED", message: "Sign in with a registered passkey." } },
			{ status: 401 },
		);

	db.exec(`
		CREATE TABLE IF NOT EXISTS passkeys (id TEXT PRIMARY KEY, public_key TEXT, counter INTEGER);
		CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires INTEGER);
		CREATE TABLE IF NOT EXISTS challenges (token TEXT PRIMARY KEY, challenge TEXT, action TEXT, first_key INTEGER, expires INTEGER);
		CREATE TABLE IF NOT EXISTS setup_attempts (attempted INTEGER);
	`);

	const team = accounts(db);

	function token(c: Context) {
		return hash(getCookie(c, session) ?? "").toString("hex");
	}

	function signedIn(c: Context) {
		return Boolean(team.current(token(c)));
	}

	function startSession(c: Context, member: string) {
		const value = randomBytes(32).toString("hex");
		const stored = hash(value).toString("hex");
		db.prepare("DELETE FROM sessions WHERE expires <= ? OR token = ?").run(Date.now(), token(c));
		db.prepare("INSERT INTO sessions VALUES (?, ?)").run(stored, Date.now() + SESSION_SECONDS * 1000);
		db.prepare("DELETE FROM logins WHERE token NOT IN (SELECT token FROM sessions)").run();
		db.prepare("INSERT INTO logins VALUES (?,?)").run(stored, member);
		setCookie(c, session, value, { ...cookie, maxAge: SESSION_SECONDS });
	}

	function allowSetup(secret: unknown) {
		if (!setupSecret || typeof secret !== "string") return false;
		db.prepare("DELETE FROM setup_attempts WHERE attempted < ?").run(Date.now() - 60000);
		if (db.prepare("SELECT 1 FROM setup_attempts LIMIT 1 OFFSET 9").get()) return false;
		db.prepare("INSERT INTO setup_attempts VALUES (?)").run(Date.now());
		return timingSafeEqual(hash(secret), hash(setupSecret));
	}

	app.use("*", async (c, next) => {
		c.header("Cache-Control", "no-store");
		if (new URL(c.req.url).origin !== origin) return denied();
		if (c.req.method !== "GET" && c.req.header("Origin") !== origin) return denied();
		await next();
	});

	app.get("/admin/api/session", (c) =>
		c.json({ data: { signedIn: signedIn(c), enrolled: team.enrolled(), providers: Object.keys(providers) } }),
	);

	app.get("/admin/api/team", (c) => {
		const member = team.current(token(c));
		if (!member) return denied();
		const everyone = db
			.prepare("SELECT id,name,(SELECT COUNT(*) FROM member_keys WHERE member=members.id) AS devices FROM members")
			.all() as { id: string; name: string; devices: number }[];
		const members = everyone.map((one) => ({ ...one, accounts: team.connected(one.id) }));
		return c.json({
			data: {
				member,
				accounts: team.connected(member),
				providers: Object.keys(providers),
				members: member === "admin" ? members : [],
			},
		});
	});

	app.post("/admin/api/team", async (c) => {
		const { action, name, id } = await requestFields(c);
		const member = team.current(token(c));
		if (!member) return denied();
		if (action === "recovery") return c.json({ data: team.issue(member, 365 * 86400000) });
		if (member !== "admin") return denied();
		if (action === "invite" && typeof name === "string" && name.trim() && name.length <= 80) {
			if (db.prepare("SELECT 1 FROM members WHERE name=?").get(name.trim()))
				return c.json({ error: { code: "NAME_TAKEN", message: "Name already in use" } }, 409);
			const code = db.transaction(() => team.issue(team.invite(name.trim()), 86400000));
			return c.json({ data: code });
		}
		if (action === "remove" && typeof id === "string" && id !== "admin") {
			team.remove(id);
			return c.json({ data: true });
		}
		return denied();
	});

	app.post("/admin/api/logout", (c) => {
		db.prepare("DELETE FROM sessions WHERE token = ?").run(token(c));
		setCookie(c, session, "", { ...cookie, maxAge: 0 });
		return c.json({ data: true });
	});

	app.post("/admin/api/options", async (c) => {
		const { action, secret } = await requestFields(c);
		const first = !team.enrolled();
		const code = !first && typeof secret === "string" && secret ? secret : undefined;
		const member = first ? "admin" : code ? team.resolve(code) : team.current(token(c));
		if (action === "register") {
			if (!member || (first && !allowSetup(secret))) return denied();
		} else if (action !== "login" || first) return denied();

		const options =
			action === "register"
				? await generateRegistrationOptions({
						rpName: "CMS for Hugo",
						rpID,
						userName: (db.prepare("SELECT name FROM members WHERE id=?").get(member!) as { name: string }).name,
						userID: new TextEncoder().encode(member!),
						authenticatorSelection: { residentKey: "required", userVerification: "required" },
						excludeCredentials: db.prepare("SELECT credential AS id FROM member_keys WHERE member=?").all(member!) as {
							id: string;
						}[],
					})
				: await generateAuthenticationOptions({ rpID, userVerification: "required" });

		const ticket = randomBytes(32).toString("hex");
		db.prepare("DELETE FROM challenges WHERE expires <= ?").run(Date.now());
		db.prepare("INSERT INTO challenges VALUES (?, ?, ?, ?, ?)").run(
			ticket,
			options.challenge,
			action,
			Number(first),
			Date.now() + 180000,
		);
		if (action === "register") team.begin(ticket, member!, code);
		setCookie(c, ceremony, ticket, { ...cookie, maxAge: 180 });
		return c.json({ data: options });
	});

	app.post("/admin/api/verify", async (c) => {
		// The library checks the shape when it verifies the response.
		const response = await c.req.json<RegistrationResponseJSON & AuthenticationResponseJSON>();
		const id = getCookie(c, ceremony) ?? "";
		const ticket = db.prepare("SELECT * FROM challenges WHERE token = ? AND expires > ?").get(id, Date.now()) as
			Ticket | undefined;
		db.prepare("DELETE FROM challenges WHERE token = ?").run(id);
		if (!ticket) return denied();
		const expected = {
			expectedOrigin: origin,
			expectedRPID: rpID,
			expectedChallenge: ticket.challenge,
			requireUserVerification: true,
		};

		let member: string | undefined;
		if (ticket.action === "register") {
			const result = await verifyRegistrationResponse({ response, ...expected }).catch(() => null);
			if (!result?.verified || (ticket.first_key && team.enrolled())) return denied();
			const key = result.registrationInfo.credential;
			member = db.transaction(() => {
				const account = team.finish(id, ticket.first_key ? "admin" : team.current(token(c)));
				if (!account) return;
				db.prepare("INSERT INTO passkeys VALUES (?,?,?)").run(
					key.id,
					Buffer.from(key.publicKey).toString("base64"),
					key.counter,
				);
				db.prepare("INSERT INTO member_keys VALUES (?,?)").run(key.id, account);
				return account;
			});
		} else {
			const key = db.prepare("SELECT * FROM passkeys WHERE id = ?").get(response.id) as Key | undefined;
			if (!key) return denied();
			const credential = {
				id: key.id,
				publicKey: Uint8Array.from(Buffer.from(key.public_key, "base64")),
				counter: key.counter,
			};
			const result = await verifyAuthenticationResponse({ response, credential, ...expected }).catch(() => null);
			if (!result?.verified) return denied();
			member = team.owner(key.id);
			db.prepare("UPDATE passkeys SET counter = MAX(counter, ?) WHERE id = ?").run(
				result.authenticationInfo.newCounter,
				key.id,
			);
		}

		if (!member) return denied();
		startSession(c, member);
		return c.json({ data: true });
	});

	function callbackOf(provider: ProviderName) {
		return `${origin}/admin/api/logins/${provider}/callback`;
	}

	/** Sends the person to GitHub or Google. A session or a code decides who gets the account connected. */
	app.post("/admin/api/logins/:provider", async (c) => {
		const name = c.req.param("provider") as ProviderName;
		const provider = providers[name];
		if (!provider || !team.enrolled()) return denied();

		const { secret } = await requestFields(c);
		const code = typeof secret === "string" && secret ? secret : undefined;
		const member = code ? team.resolve(code) : team.current(token(c));
		if (code && !member) return denied();

		const { state, verifier } = team.leave(name, HANDSHAKE_SECONDS * 1000, member, code);
		// The provider sends the person back from another site, and a Strict cookie would stay behind.
		setCookie(c, departure, state, { ...cookie, sameSite: "Lax", maxAge: HANDSHAKE_SECONDS });
		return c.json({ data: provider.authorizeUrl({ callback: callbackOf(name), state, verifier }) });
	});

	app.get("/admin/api/logins/:provider/callback", async (c) => {
		const name = c.req.param("provider") as ProviderName;
		const { state = "", code } = c.req.query();
		const started = state && state === getCookie(c, departure) ? team.handshake(state) : undefined;
		setCookie(c, departure, "", { ...cookie, sameSite: "Lax", maxAge: 0 });

		const connecting = Boolean(started?.member && !started.code);
		const back = (problem?: Refusal | "canceled" | "failed") =>
			c.redirect((connecting ? "/admin/team" : "/admin/") + (problem ? "#login=" + problem : ""));
		const provider = providers[name];
		if (!provider || started?.provider !== name) return back("expired");
		if (!code) {
			team.abandon(state);
			return back("canceled");
		}

		const account = await provider
			.identify({ callback: callbackOf(name), code, verifier: started.verifier })
			.catch(() => undefined);
		if (!account) {
			team.abandon(state);
			return back("failed");
		}

		const arrival = team.arrive(state, account);
		if ("refused" in arrival) return back(arrival.refused);
		startSession(c, arrival.member);
		return back();
	});

	app.delete("/admin/api/logins/:provider", (c) => {
		const member = team.current(token(c));
		if (!member) return denied();
		if (!team.disconnect(member, c.req.param("provider") as ProviderName))
			return c.json(
				{
					error: {
						code: "LAST_LOGIN",
						message: "This is your only way to sign in. Add a passkey or connect another account first.",
					},
				},
				409,
			);
		return c.json({ data: true });
	});

	app.all("*", (c) => {
		const member = team.current(token(c));
		return member ? api.fetch(c.req.raw, { member }) : denied();
	});
	return app;
}
