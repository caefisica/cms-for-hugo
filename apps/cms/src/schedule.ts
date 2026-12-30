import type { CmsRuntime } from "./api.js";
import type { CmsStore } from "./store.js";

interface Job {
	page: string;
	revision: string;
	due: number;
	error: string | null;
}

export function publicationQueue(store: CmsStore, runtime: CmsRuntime) {
	const db = store.db;
	db.exec(
		"CREATE TABLE IF NOT EXISTS publication_queue (page TEXT PRIMARY KEY, revision TEXT, due INTEGER, error TEXT)",
	);
	let timer: ReturnType<typeof setTimeout> | undefined;

	function lookup(id: string) {
		return db.prepare("SELECT * FROM publication_queue WHERE page=?").get(id) as Job | undefined;
	}

	function cancel(id: string) {
		db.prepare("DELETE FROM publication_queue WHERE page=?").run(id);
	}

	async function schedule(id: string, revision: string, due: number) {
		db.prepare("INSERT OR REPLACE INTO publication_queue VALUES (?,?,?,NULL)").run(id, revision, due);
	}

	async function publishDue() {
		const jobs = db.prepare("SELECT * FROM publication_queue WHERE due<=? AND error IS NULL").all(Date.now()) as Job[];
		for (const job of jobs) {
			const page = store.page(job.page);
			if (!page || page.draft !== job.revision || store.conflict(page.id)) {
				cancel(job.page);
				continue;
			}

			try {
				await runtime.assertPublishReady?.();
				store.setLive(page.id, page.draft);
				await runtime.exportPublished(store);
				cancel(page.id);
			} catch {
				store.setLive(page.id, page.live);
				db.prepare("UPDATE publication_queue SET error=? WHERE page=?").run(
					"Publication failed. Check the target and reschedule.",
					page.id,
				);
			}
		}
	}

	async function arm(wake: () => Promise<void>) {
		const row = db.prepare("SELECT MIN(due) AS due FROM publication_queue WHERE error IS NULL").get() as {
			due: number | null;
		};
		clearTimeout(timer);
		if (row.due === null) return;
		if (runtime.setAlarm) return runtime.setAlarm(row.due);
		timer = setTimeout(() => void wake(), Math.min(2147483647, Math.max(0, row.due - Date.now())));
		timer.unref();
	}

	return { lookup, cancel, schedule, publishDue, arm };
}
