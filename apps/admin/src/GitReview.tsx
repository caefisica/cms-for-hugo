import { useQuery } from "@tanstack/react-query";
import { useRef } from "react";
import { Button } from "./Button";
import { request, type Document } from "./client";
import { ui } from "./interfaceText";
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
				{ui.review.heading}
			</Button>
			<dialog ref={dialog} className={styles.review} aria-label={ui.review.heading}>
				<h2>{ui.review.heading}</h2>
				{current ? (
					<>
						<div className={styles.columns}>
							<section>
								<h3>{ui.review.base}</h3>
								<pre>{data.base ?? ui.review.newPage}</pre>
							</section>
							<section>
								<h3>{ui.review.draft}</h3>
								<pre>{page.source}</pre>
							</section>
							<section>
								<h3>Git</h3>
								<pre>{data.remote ?? ui.review.deleted}</pre>
							</section>
						</div>
						<p>{ui.review.help}</p>
						<Button disabled={busy} onClick={() => onResolve("draft")}>
							{ui.review.keepDraft}
						</Button>
						{page.live && (
							<Button disabled={busy} onClick={() => onResolve("remote")}>
								{ui.review.useGit}
							</Button>
						)}
					</>
				) : (
					<p>{error?.message ?? (data ? ui.review.reload : ui.review.loading)}</p>
				)}
				<Button onClick={() => dialog.current?.close()}>{ui.close}</Button>
			</dialog>
		</section>
	);
}
