import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "./Button";
import { request, title, type Page, type Publication } from "./client";
import { publicationsQuery, refreshSite } from "./queries";
import styles from "./Publications.module.css";

/** Follows each change to the site until visitors can see it, and takes it back. */
export function Publications({ pages }: { pages: Page[] }) {
	const client = useQueryClient();
	const { data, error: loadError } = useQuery(publicationsQuery);
	const [undoing, setUndoing] = useState<string>();
	const [notice, setNotice] = useState("");
	const [error, setError] = useState("");

	async function undo({ id, pages: changed }: Publication) {
		if (undoing) return;
		const names = changed.length === 1 ? "this page" : `these ${changed.length} pages`;
		if (!confirm(`Return ${names} to how the site had them before? Your drafts stay as they are.`)) return;

		setUndoing(id);
		setError("");
		setNotice("");
		try {
			await request("import", "POST");
			await request("publications/" + id + "/undo", "POST");
			setNotice("Undo sent. The earlier version returns when the site finishes building.");
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "Request failed");
		} finally {
			await refreshSite(client);
			setUndoing(undefined);
		}
	}

	if (data && !data.hasLiveStatus) return <p>Publications are listed only for a site connected to GitHub.</p>;

	return (
		<section className={styles.publications}>
			<p role="alert">{error || loadError?.message}</p>
			<p role="status">{notice}</p>
			{!data && !loadError && <p>Loading…</p>}
			{data && !data.publications.length && <p>Nothing has been published from here yet.</p>}
			{data?.publications.map((item) => (
				<PublicationItem
					key={item.id}
					publication={item}
					pages={pages}
					undoing={undoing === item.id}
					onUndo={() => undo(item)}
				/>
			))}
		</section>
	);
}

const STATUS = {
	building: "Building the site",
	live: "Live",
	failed: "Failed",
	unknown: "No result reported",
};

const EXPLANATION = {
	building: "This usually takes a few minutes.",
	live: undefined,
	failed: "Visitors may still see the earlier version. Check the build log, then publish a fix or undo.",
	unknown: "The site’s build did not say how it ended. Check the site itself.",
};

interface ItemProps {
	publication: Publication;
	pages: Page[];
	undoing: boolean;
	onUndo(): void;
}

function PublicationItem({ publication, pages, undoing, onUndo }: ItemProps) {
	const { status, subject, authors, run, created, undone, canUndo } = publication;
	const time = new Date(created).toLocaleString();
	const names = publication.pages.map(({ id, path }) => {
		const page = pages.find((candidate) => candidate.id === id);
		return page ? title(page) : path;
	});

	return (
		<article className={styles.publication} aria-label={subject + ", " + time}>
			<header className={styles.summary}>
				<strong role="status" className={styles.status} data-status={status}>
					{STATUS[status]}
				</strong>
				<span>
					{authors.length > 0 && authors.join(", ") + " · "}
					<time>{time}</time>
				</span>
			</header>
			<p>
				<span className={styles.subject}>{subject}</span>
				{!subject.endsWith(names.join(", ")) && <small className={styles.pages}>{names.join(", ")}</small>}
			</p>
			{undone ? <p>Undone by a later publication.</p> : EXPLANATION[status] && <p>{EXPLANATION[status]}</p>}
			<div className={styles.actions}>
				{canUndo && (
					<Button
						className={styles.action}
						aria-busy={undoing}
						aria-label={`Undo ${subject}, ${time}`}
						onClick={onUndo}
					>
						{undoing ? "Undoing…" : "Undo"}
					</Button>
				)}
				{run && (
					<a className={styles.run} href={run} target="_blank" rel="noreferrer" aria-label={"Build log of " + subject}>
						Build log
					</a>
				)}
			</div>
		</article>
	);
}
