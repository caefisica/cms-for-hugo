import { randomBytes, createHash } from "node:crypto";
import { Authors } from "./authors.js";
import type { SqlDatabase } from "./store.js";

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
		INSERT OR IGNORE INTO members VALUES ('admin','Administrator');
		INSERT OR IGNORE INTO member_keys SELECT id,'admin' FROM passkeys;
	`);

	const authors = new Authors(db);
	const members = db.prepare("SELECT id,name FROM members").all() as { id: string; name: string }[];
	for (const { id, name } of members) authors.add(id, name);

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

	function clearAccess(member: string) {
		db.prepare("DELETE FROM passkeys WHERE id IN (SELECT credential FROM member_keys WHERE member=?)").run(member);
		db.prepare("DELETE FROM member_keys WHERE member=?").run(member);
		db.prepare("DELETE FROM logins WHERE member=?").run(member);
		db.prepare("DELETE FROM grants WHERE member=?").run(member);
		db.prepare("DELETE FROM registrations WHERE member=?").run(member);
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
		if (!db.prepare("SELECT 1 FROM grants WHERE member=? AND code=? AND expires>?").get(member, code, Date.now()))
			return;
		clearAccess(member);
		return member;
	}

	return { owner, current, invite, issue, resolve, remove, begin, finish };
}
