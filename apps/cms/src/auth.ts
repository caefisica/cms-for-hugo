import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { Hono, type Context } from "hono";
import { getCookie, setCookie } from "hono/cookie";
import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	verifyAuthenticationResponse,
	verifyRegistrationResponse,
} from "@simplewebauthn/server";
import type { SqlDatabase } from "./store.js";

type Key = { id: string; public_key: string; counter: number };
type Ticket = { challenge: string; action: string; first_key: number };

function hash(value: string) {
	return createHash("sha256").update(value).digest();
}

export function protectAdmin(api: Hono, db: SqlDatabase, origin: string, setupSecret?: string) {
	const app = new Hono();
	const rpID = new URL(origin).hostname;
	const secure = origin.startsWith("https:");
	const prefix = secure ? "__Host-" : "";
	const session = prefix + "cms-session";
	const ceremony = prefix + "cms-challenge";
	const cookie = { httpOnly: true, secure, sameSite: "Strict" as const, path: "/" };
	const denied = () => Response.json({ error: { message: "Sign in with a registered passkey." } }, { status: 401 });

	db.exec(`
		CREATE TABLE IF NOT EXISTS passkeys (id TEXT PRIMARY KEY, public_key TEXT, counter INTEGER);
		CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires INTEGER);
		CREATE TABLE IF NOT EXISTS challenges (token TEXT PRIMARY KEY, challenge TEXT, action TEXT, first_key INTEGER, expires INTEGER);
		CREATE TABLE IF NOT EXISTS setup_attempts (attempted INTEGER);
	`);

	function token(c: Context) {
		return hash(getCookie(c, session) ?? "").toString("hex");
	}

	function signedIn(c: Context) {
		return Boolean(db.prepare("SELECT 1 FROM sessions WHERE token = ? AND expires > ?").get(token(c), Date.now()));
	}

	function hasKey() {
		return Boolean(db.prepare("SELECT 1 FROM passkeys LIMIT 1").get());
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

	app.get("/admin/api/session", (c) => c.json({ data: { signedIn: signedIn(c), enrolled: hasKey() } }));
	app.post("/admin/api/logout", (c) => {
		db.prepare("DELETE FROM sessions WHERE token = ?").run(token(c));
		setCookie(c, session, "", { ...cookie, maxAge: 0 });
		return c.json({ data: true });
	});

	app.post("/admin/api/options", async (c) => {
		const { action, secret } = await c.req.json();
		const first = !hasKey();
		if (action === "register") {
			if (first ? !allowSetup(secret) : !signedIn(c)) return denied();
		} else if (action !== "login" || first) return denied();

		const options =
			action === "register"
				? await generateRegistrationOptions({
						rpName: "CMS for Hugo",
						rpID,
						userName: "admin",
						userID: new TextEncoder().encode("admin"),
						authenticatorSelection: { residentKey: "required", userVerification: "required" },
						excludeCredentials: db.prepare("SELECT id FROM passkeys").all() as { id: string }[],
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
		setCookie(c, ceremony, ticket, { ...cookie, maxAge: 180 });
		return c.json({ data: options });
	});

	app.post("/admin/api/verify", async (c) => {
		const response = await c.req.json();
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

		if (ticket.action === "register") {
			const result = await verifyRegistrationResponse({ response, ...expected }).catch(() => null);
			if (!result?.verified || (ticket.first_key ? hasKey() : !signedIn(c))) return denied();
			const key = result.registrationInfo.credential;
			db.prepare("INSERT INTO passkeys VALUES (?, ?, ?)").run(
				key.id,
				Buffer.from(key.publicKey).toString("base64"),
				key.counter,
			);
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
			db.prepare("UPDATE passkeys SET counter = MAX(counter, ?) WHERE id = ?").run(
				result.authenticationInfo.newCounter,
				key.id,
			);
		}

		const value = randomBytes(32).toString("hex");
		const lifetime = 12 * 60 * 60;
		db.prepare("DELETE FROM sessions WHERE expires <= ? OR token = ?").run(Date.now(), token(c));
		db.prepare("INSERT INTO sessions VALUES (?, ?)").run(hash(value).toString("hex"), Date.now() + lifetime * 1000);
		setCookie(c, session, value, { ...cookie, maxAge: lifetime });
		return c.json({ data: true });
	});

	app.all("*", (c) => (signedIn(c) ? api.fetch(c.req.raw) : denied()));
	return app;
}
