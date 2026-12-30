import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { Button } from "./Button";
import { request, type Document } from "./client";
import styles from "./GitReview.module.css";

interface Props {
	page: Document;
	busy: boolean;
	onResolve(choice: "draft" | "remote"): void;
}

type Review = Pick<Document, "draft" | "live"> & { base: string | null; remote: string | null };

export function GitReview({ page, busy, onResolve }: Props) {
	const dialog = useRef<HTMLDialogElement>(null);
	const { data, error } = useQuery({
		queryKey: ["content", page.id, "review", page.draft, page.live],
		queryFn: () => request<Review>("pages/" + page.id + "/conflict"),
	});
	const current = data && data.draft === page.draft && data.live === page.live;

	return (
		<section className={styles.notice}>
			<Button disabled={busy} onClick={() => dialog.current?.showModal()}>
				Review Git changes
			</Button>
			<dialog ref={dialog} className={styles.review} aria-label="Review Git changes">
				<h2>Review Git changes</h2>
				{current ? (
					<>
						<div className={styles.columns}>
							<section>
								<h3>Common base</h3>
								<pre>{data.base ?? "New page"}</pre>
							</section>
							<section>
								<h3>Your draft</h3>
								<pre>{page.source}</pre>
							</section>
							<section>
								<h3>Git</h3>
								<pre>{data.remote ?? "Deleted from Git"}</pre>
							</section>
						</div>
						<p>Your choice won’t publish the page. Previous revisions stay in history.</p>
						<Button disabled={busy} onClick={() => onResolve("draft")}>
							Keep draft
						</Button>
						{page.live && (
							<Button disabled={busy} onClick={() => onResolve("remote")}>
								Use Git version
							</Button>
						)}
					</>
				) : (
					<p>{error?.message ?? (data ? "Reload to review the latest changes." : "Loading revisions…")}</p>
				)}
				<Button onClick={() => dialog.current?.close()}>Close</Button>
			</dialog>
		</section>
	);
}
