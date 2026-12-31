import { randomBytes, createHash } from "node:crypto";
import { Authors } from "./authors.js";
import type { ExternalAccount, ProviderName } from "./login-providers.js";
import type { SqlDatabase } from "./store.js";

/** A sign-in that waits for the person to come back from GitHub or Google. */
export interface Handshake {
	provider: ProviderName;
	verifier: string;
	/** Who gets the account connected. Null when the person only signs in with an account they connected before. */
	member: string | null;
	/** The digest of the invitation or recovery code that started it. */
	code: string | null;
}

/** Why an account from GitHub or Google did not sign anyone in. */
export type Refusal = "unknown" | "taken" | "expired";

function digest(value: string) {
	return createHash("sha256").update(value).digest("hex");
}

export function accounts(db: SqlDatabase) {
	db.exec(`
		CREATE TABLE IF NOT EXISTS members (id TEXT PRIMARY KEY, name TEXT UNIQUE NOT NULL);
		CREATE TABLE IF NOT EXISTS member_keys (credential TEXT PRIMARY KEY, member TEXT NOT NULL);
		CREATE TABLE IF NOT EXISTS logins (token TEXT PRIMARY KEY, member TEXT NOT NULL);
		CREATE TABLE IF NOT EXISTS grants (code TEXT PRIMARY KEY, member TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL);
		CREATE TABLE IF NOT EXISTS registrations (ticket TEXT PRIMARY KEY, member TEXT NOT NULL, code TEXT);
		CREATE TABLE IF NOT EXISTS identities (
			provider TEXT NOT NULL, subject TEXT NOT NULL, member TEXT NOT NULL, label TEXT NOT NULL,
			PRIMARY KEY (provider, subject), UNIQUE (member, provider)
		);
		CREATE TABLE IF NOT EXISTS handshakes (
			state TEXT PRIMARY KEY, provider TEXT NOT NULL, verifier TEXT NOT NULL,
			member TEXT, code TEXT, expires INTEGER NOT NULL
		);
		INSERT OR IGNORE INTO members VALUES ('admin','Administrator');
		INSERT OR IGNORE INTO member_keys SELECT id,'admin' FROM passkeys;
	`);

	const authors = new Authors(db);
	const members = db.prepare("SELECT id,name FROM members").all() as { id: string; name: string }[];
	for (const { id, name } of members) authors.add(id, name);

	/** Whether anyone can sign in yet. Until then, the setup code creates the first passkey. */
	function enrolled() {
		return Boolean(db.prepare("SELECT 1 FROM passkeys UNION ALL SELECT 1 FROM identities LIMIT 1").get());
	}

	function owner(credential: string) {
		return (
			db.prepare("SELECT member FROM member_keys WHERE credential=?").get(credential) as { member: string } | undefined
		)?.member;
	}

	function current(token: string) {
		const row = db
			.prepare("SELECT member FROM logins JOIN sessions USING(token) WHERE token=? AND expires>?")
			.get(token, Date.now()) as { member: string } | undefined;
		return row?.member;
	}

	function invite(name: string) {
		const id = crypto.randomUUID();
		db.prepare("INSERT INTO members VALUES (?,?)").run(id, name);
		authors.add(id, name);
		return id;
	}

	function issue(member: string, lifetime: number) {
		const code = randomBytes(24).toString("base64url");
		db.prepare("INSERT OR REPLACE INTO grants VALUES (?,?,?)").run(digest(code), member, Date.now() + lifetime);
		return code;
	}

	function resolve(code: string) {
		return (
			db.prepare("SELECT member FROM grants WHERE code=? AND expires>?").get(digest(code), Date.now()) as
				{ member: string } | undefined
		)?.member;
	}

	function isGranted(member: string, codeDigest: string) {
		return Boolean(
			db.prepare("SELECT 1 FROM grants WHERE member=? AND code=? AND expires>?").get(member, codeDigest, Date.now()),
		);
	}

	function clearAccess(member: string) {
		db.prepare("DELETE FROM passkeys WHERE id IN (SELECT credential FROM member_keys WHERE member=?)").run(member);
		db.prepare("DELETE FROM member_keys WHERE member=?").run(member);
		db.prepare("DELETE FROM identities WHERE member=?").run(member);
		db.prepare("DELETE FROM logins WHERE member=?").run(member);
		db.prepare("DELETE FROM grants WHERE member=?").run(member);
		db.prepare("DELETE FROM registrations WHERE member=?").run(member);
		db.prepare("DELETE FROM handshakes WHERE member=?").run(member);
	}

	function remove(member: string) {
		db.transaction(() => {
			clearAccess(member);
			db.prepare("DELETE FROM members WHERE id=?").run(member);
		});
	}

	function begin(ticket: string, member: string, code?: string) {
		db.prepare("DELETE FROM registrations WHERE ticket NOT IN (SELECT token FROM challenges)").run();
		db.prepare("INSERT INTO registrations VALUES (?,?,?)").run(ticket, member, code ? digest(code) : null);
	}

	function finish(ticket: string, authenticated?: string) {
		const registration = db.prepare("SELECT member,code FROM registrations WHERE ticket=?").get(ticket) as
			{ member: string; code: string | null } | undefined;
		if (!registration) return;
		const { member, code } = registration;
		if (!code) return member === authenticated ? member : undefined;
		if (!isGranted(member, code)) return;
		clearAccess(member);
		return member;
	}

	function leave(provider: ProviderName, lifetime: number, member?: string, code?: string) {
		const state = randomBytes(32).toString("base64url");
		const verifier = randomBytes(32).toString("base64url");
		db.prepare("DELETE FROM handshakes WHERE expires<=?").run(Date.now());
		db.prepare("INSERT INTO handshakes VALUES (?,?,?,?,?,?)").run(
			state,
			provider,
			verifier,
			member ?? null,
			code ? digest(code) : null,
			Date.now() + lifetime,
		);
		return { state, verifier };
	}

	function handshake(state: string) {
		return db.prepare("SELECT * FROM handshakes WHERE state=? AND expires>?").get(state, Date.now()) as
			Handshake | undefined;
	}

	function abandon(state: string) {
		db.prepare("DELETE FROM handshakes WHERE state=?").run(state);
	}

	function connect(member: string, provider: ProviderName, { subject, label }: ExternalAccount) {
		db.prepare("DELETE FROM identities WHERE member=? AND provider=?").run(member, provider);
		db.prepare("INSERT INTO identities VALUES (?,?,?,?)").run(provider, subject, member, label);
		const author = authors.get(member);
		if (provider === "github" && author) authors.update({ ...author, login: label, github: Number(subject) });
	}

	/** Signs in the account's owner. When a member or a code started the handshake, connects the account to them. */
	function arrive(state: string, account: ExternalAccount): { member: string } | { refused: Refusal } {
		return db.transaction(() => {
			// Read again: the member can lose their access while the provider answers.
			const started = handshake(state);
			abandon(state);
			if (!started) return { refused: "expired" };

			const { provider, member, code } = started;
			const owned = db
				.prepare("SELECT member FROM identities WHERE provider=? AND subject=?")
				.get(provider, account.subject) as { member: string } | undefined;
			if (!member) return owned ?? { refused: "unknown" };
			if (owned && owned.member !== member) return { refused: "taken" };

			if (code) {
				if (!isGranted(member, code)) return { refused: "expired" };
				clearAccess(member);
			}
			connect(member, provider, account);
			return { member };
		});
	}

	/** The member's accounts at GitHub and Google. */
	function connected(member: string) {
		return db.prepare("SELECT provider,label FROM identities WHERE member=? ORDER BY provider").all(member) as {
			provider: ProviderName;
			label: string;
		}[];
	}

	/** Refuses to remove the member's only way to sign in. */
	function disconnect(member: string, provider: ProviderName) {
		const passkey = db.prepare("SELECT 1 FROM member_keys WHERE member=?").get(member);
		const others = connected(member).filter((identity) => identity.provider !== provider);
		if (!passkey && !others.length) return false;

		db.prepare("DELETE FROM identities WHERE member=? AND provider=?").run(member, provider);
		const author = authors.get(member);
		if (provider === "github" && author) authors.update({ ...author, login: null, github: null });
		return true;
	}

	return {
		enrolled,
		owner,
		current,
		invite,
		issue,
		resolve,
		remove,
		begin,
		finish,
		leave,
		handshake,
		abandon,
		arrive,
		connected,
		disconnect,
	};
}
