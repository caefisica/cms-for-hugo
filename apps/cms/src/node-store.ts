import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { CmsStore, type SqlDatabase, type SqlStatement } from "./store.js";

function statement(db: DatabaseSync, sql: string): SqlStatement {
	const prepared = db.prepare(sql);
	return {
		run: (...params: unknown[]) => {
			prepared.run(...(params as never[]));
		},
		get: (...params: unknown[]) => prepared.get(...(params as never[])),
		all: (...params: unknown[]) => prepared.all(...(params as never[])) as unknown[],
	};
}

export function createNodeSqlDatabase(path: string): SqlDatabase {
	if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
	const db = new DatabaseSync(path);
	return {
		exec: (sql) => db.exec(sql),
		prepare: (sql) => statement(db, sql),
		transaction: <T>(work: () => T): T => {
			db.exec("BEGIN");
			try {
				const result = work();
				db.exec("COMMIT");
				return result;
			} catch (error) {
				db.exec("ROLLBACK");
				throw error;
			}
		},
	};
}

export function createNodeCmsStore(path: string): CmsStore {
	return new CmsStore(createNodeSqlDatabase(path));
}
