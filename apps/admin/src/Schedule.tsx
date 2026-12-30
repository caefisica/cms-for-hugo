import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { fullTime } from "./Ago";
import { request, type Page } from "./client";
import { Button } from "./Button";
import styles from "./Schedule.module.css";

type Job = { due: number; error: string | null } | null;

export function Schedule({ page, disabled }: { page: Page; disabled: boolean }) {
	const client = useQueryClient();
	const [date, setDate] = useState("");
	const [error, setError] = useState("");
	const path = "pages/" + page.id + "/schedule";
	const queryKey = ["schedule", page.id, page.draft, page.live];
	const {
		data: job,
		error: loadError,
		isPending,
	} = useQuery({
		queryKey,
		queryFn: () => request<Job>(path),
	});

	async function submit(due: number | null) {
		try {
			setError("");
			client.setQueryData(queryKey, await request<Job>(path, "POST", { draft: page.draft, due }));
		} catch (cause) {
			setError(String(cause));
		}
	}

	return (
		<details className={styles.schedule} open={!!job}>
			<summary>Schedule publication</summary>
			{job ? (
				<>
					<p>{job.error || fullTime(job.due)}</p>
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
					<Button disabled={disabled || isPending || !date} onClick={() => submit(new Date(date).getTime())}>
						Schedule
					</Button>
				</>
			)}
			<p>Local time. Saving a new draft cancels the schedule. The server must be running.</p>
			<p role="alert">{error || loadError?.message}</p>
		</details>
	);
}
