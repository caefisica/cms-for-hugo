import type { SqlDatabase } from "./store.js";

/** How the site's Git history names a member. It outlives the member's account. */
export interface Author {
	/** The member's ID. */
	id: string;
	name: string;
	/** The GitHub account that commits link to. */
	login: string | null;
	github: number | null;
}

export class Authors {
	constructor(private readonly db: SqlDatabase) {
		db.exec(
			"CREATE TABLE IF NOT EXISTS authors (id TEXT PRIMARY KEY, name TEXT NOT NULL, login TEXT, github INTEGER)",
		);
	}

	/** Leaves an author who is already there as they are. */
	add(id: string, name: string) {
		this.db.prepare("INSERT OR IGNORE INTO authors VALUES (?, ?, NULL, NULL)").run(id, name);
	}

	get(id: string) {
		return this.db.prepare("SELECT * FROM authors WHERE id = ?").get(id) as Author | undefined;
	}

	update({ id, name, login, github }: Author) {
		this.db
			.prepare("UPDATE authors SET name = ?, login = ?, github = ? WHERE id = ?")
			.run(name, login, github, id);
	}
}

/** GitHub links the first form to a profile. Nobody can claim an address that ends in .invalid. */
function address({ id, login, github }: Author) {
	return login && github ? `${github}+${login}@users.noreply.github.com` : id + "@cms-for-hugo.invalid";
}

/** Adds the trailers that GitHub reads as co-authors. */
export function creditAuthors(message: string, authors: Author[]) {
	if (!authors.length) return message;
	const trailers = authors.map((author) => {
		const name = author.name.replace(/[<>\p{Cc}]/gu, "").trim();
		return `Co-authored-by: ${name || "Editor"} <${address(author)}>`;
	});
	return message + "\n\n" + trailers.join("\n");
}

export function creditedNames(message: string) {
	// The first line is the note of an editor, which can hold any text.
	const trailers = message.slice(message.indexOf("\n") + 1);
	return [...trailers.matchAll(/^Co-authored-by: (.+) <[^<>]*>$/gm)].map(([, name]) => name);
}
