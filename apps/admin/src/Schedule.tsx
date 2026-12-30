import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { fullTime } from "./Ago";
import { request, type Page } from "./client";
import { Button } from "./Button";
import { ui } from "./interfaceText";
import styles from "./Schedule.module.css";

type Job = { due: number; error: string | null } | null;

export function Schedule({ page, disabled }: { page: Page; disabled: boolean }) {
	const client = useQueryClient();
	const [date, setDate] = useState("");
	const [error, setError] = useState("");
	const path = "pages/" + page.id + "/schedule";
	const queryKey = ["schedule", page.id, page.draft, page.live];
	const { data: job, error: loadError, isPending } = useQuery({ queryKey, queryFn: () => request<Job>(path) });

	async function submit(due: number | null) {
		try {
			setError("");
			client.setQueryData(queryKey, await request<Job>(path, "POST", { draft: page.draft, due }));
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : ui.requestFailed);
		}
	}

	return (
		<details className={styles.schedule} open={!!job}>
			<summary>{ui.schedule.heading}</summary>
			{job ? (
				<>
					<p>{job.error ? ui.schedule.failed : fullTime(job.due)}</p>
					<Button onClick={() => submit(null)}>{ui.schedule.cancel}</Button>
				</>
			) : (
				<>
					<input
						type="datetime-local"
						aria-label={ui.schedule.at}
						value={date}
						onChange={(event) => setDate(event.target.value)}
					/>
					<Button disabled={disabled || isPending || !date} onClick={() => submit(new Date(date).getTime())}>
						{ui.schedule.submit}
					</Button>
				</>
			)}
			<p>{ui.schedule.help}</p>
			<p role="alert">{error || loadError?.message}</p>
		</details>
	);
}
