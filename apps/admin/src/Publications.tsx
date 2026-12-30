import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ago, fullTime } from "./Ago";
import { Button } from "./Button";
import { request, type Page, type Publication } from "./client";
import { pageNames, publicationName, publicationState } from "./publicationText";
import { publicationsQuery, refreshSite } from "./queries";
import { BuildTag } from "./StatusTag";
import { ViewHeader } from "./ViewHeader";
import { useWorkspace } from "./workspaceContext";
import { ui } from "./interfaceText";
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
		if (!confirm(ui.publications.confirmUndo(changed.length))) return;

		setUndoing(id);
		setError("");
		setNotice("");
		try {
			await request("import", "POST");
			await request("publications/" + id + "/undo", "POST");
			setNotice(ui.publications.undoSent);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : ui.requestFailed);
		} finally {
			await refreshSite(client);
			setUndoing(undefined);
		}
	}

	return (
		<>
			<ViewHeader title={ui.views.publications} />
			<section className={styles.publications}>
				<p role="alert">{error || loadError?.message}</p>
				<p role="status">{notice}</p>
				{!data && !loadError && <p>{ui.loading}</p>}
				{data && !data.hasLiveStatus && <p>{ui.publications.needsGitHub}</p>}
				{data?.hasLiveStatus && !data.publications.length && <p>{ui.nothingPublished}</p>}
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

interface ItemProps {
	publication: Publication;
	pages: Page[];
	undoing: boolean;
	onUndo(): void;
}

function PublicationItem({ publication, pages, undoing, onUndo }: ItemProps) {
	const { status, note, authors, run, created, undone, canUndo } = publication;
	const { state, label } = publicationState(publication);
	const time = fullTime(created);
	const name = publicationName(publication, pages);
	const explanation = undone ? undefined : ui.publications.explanation[status];

	return (
		<article className={styles.publication} aria-label={name + ", " + time}>
			<span role="status" className={styles.status}>
				<BuildTag state={state}>{label}</BuildTag>
			</span>
			<div>
				<p className={styles.name}>{name}</p>
				{note && <p className={styles.detail}>{pageNames(publication.pages, pages)}</p>}
				<p className={styles.detail}>
					{authors.length > 0 && authors.join(", ") + " · "}
					<Ago date={created} />
				</p>
				{explanation && <p className={styles.detail}>{explanation}</p>}
			</div>
			<div className={styles.actions}>
				{run && (
					<a
						className={styles.run}
						href={run}
						target="_blank"
						rel="noreferrer"
						aria-label={ui.publications.logOf(name)}
					>
						{ui.publications.log}
					</a>
				)}
				{canUndo && (
					<Button aria-busy={undoing} aria-label={ui.publications.undoItem(name, time)} onClick={onUndo}>
						{undoing ? ui.publications.undoing : ui.publications.undo}
					</Button>
				)}
			</div>
		</article>
	);
}
