import { useEffect, useState } from "react";
import { request, type Page } from "./client";
import { Button } from "./Button";
import styles from "./Schedule.module.css";

type Job = { due: number; error: string | null } | null;

export function Schedule({ page, disabled }: { page: Page; disabled: boolean }) {
	const [job, setJob] = useState<Job>(null);
	const [date, setDate] = useState("");
	const [error, setError] = useState("");
	const path = "pages/" + page.id + "/schedule";
	useEffect(() => {
		request<Job>(path)
			.then(setJob)
			.catch((cause) => setError(String(cause)));
	}, [path, page.draft, page.live]);

	async function submit(due: number | null) {
		try {
			setError("");
			setJob(await request<Job>(path, "POST", { draft: page.draft, due }));
		} catch (cause) {
			setError(String(cause));
		}
	}

	return (
		<details className={styles.schedule} open={!!job}>
			<summary>Schedule publication</summary>
			{job ? (
				<>
					<p>{job.error || new Date(job.due).toLocaleString()}</p>
					<Button onClick={() => submit(null)}>Cancel schedule</Button>
				</>
			) : (
				<>
					<input
						type="datetime-local"
						aria-label="Publish at"
						value={date}
						onChange={(event) => setDate(event.target.value)}
					/>
					<Button disabled={disabled || !date} onClick={() => submit(new Date(date).getTime())}>
						Schedule
					</Button>
				</>
			)}
			<p>Local time. Saving a new draft cancels the schedule. The server must be running.</p>
			<p role="alert">{error}</p>
		</details>
	);
}
