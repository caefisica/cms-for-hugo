import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ago, fullTime } from "./Ago";
import { Button } from "./Button";
import { request, type Page, type Publication } from "./client";
import { publicationName, publicationState } from "./publicationText";
import { publicationsQuery, refreshSite } from "./queries";
import { BuildTag } from "./StatusTag";
import { ViewHeader } from "./ViewHeader";
import { useWorkspace } from "./workspaceContext";
import styles from "./Publications.module.css";

/** Follows each change to the site until visitors can see it, and takes it back. */
export function Publications() {
	const client = useQueryClient();
	const { library } = useWorkspace();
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

	return (
		<>
			<ViewHeader title="Publications" />
			<section className={styles.publications}>
				<p role="alert">{error || loadError?.message}</p>
				<p role="status">{notice}</p>
				{!data && !loadError && <p>Loading…</p>}
				{data && !data.hasLiveStatus && <p>Publications are listed only for a site connected to GitHub.</p>}
				{data?.hasLiveStatus && !data.publications.length && <p>Nothing has been published from here yet.</p>}
				{data?.publications.map((item) => (
					<PublicationItem
						key={item.id}
						publication={item}
						pages={library?.pages ?? []}
						undoing={undoing === item.id}
						onUndo={() => undo(item)}
					/>
				))}
			</section>
		</>
	);
}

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
	const { status, authors, run, created, undone, canUndo } = publication;
	const { state, label } = publicationState(publication);
	const time = fullTime(created);
	const name = publicationName(publication, pages);
	const explanation = undone ? undefined : EXPLANATION[status];

	return (
		<article className={styles.publication} aria-label={name + ", " + time}>
			<span role="status" className={styles.status}>
				<BuildTag state={state}>{label}</BuildTag>
			</span>
			<div>
				<p className={styles.name}>{name}</p>
				<p className={styles.detail}>
					{authors.length > 0 && authors.join(", ") + " · "}
					<Ago date={created} />
				</p>
				{explanation && <p className={styles.detail}>{explanation}</p>}
			</div>
			<div className={styles.actions}>
				{run && (
					<a className={styles.run} href={run} target="_blank" rel="noreferrer" aria-label={"Build log of " + name}>
						Build log
					</a>
				)}
				{canUndo && (
					<Button aria-busy={undoing} aria-label={`Undo ${name}, ${time}`} onClick={onUndo}>
						{undoing ? "Undoing…" : "Undo"}
					</Button>
				)}
			</div>
		</article>
	);
}
