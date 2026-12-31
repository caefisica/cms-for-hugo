import { useEffect, useRef, useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "./Button";
import { UnpublishedChanges } from "./Changes";
import { request, type Page } from "./client";
import { publicationsQuery } from "./queries";
import { ui } from "./interfaceText";
import styles from "./PublishDialog.module.css";

const LONGEST_NOTE = 100;

export interface PublishedDraft extends Pick<Page, "id" | "live" | "draft"> {
	name: string;
}

interface Props {
	pages: PublishedDraft[];
	/** What is special about this publication, such as a version that was staged. */
	detail?: string;
	onPublish(note: string): void;
	onClose(): void;
}

/** Confirms a publication and asks what changed. Publishing never waits for the suggestion. */
export function PublishDialog({ pages, detail, onPublish, onClose }: Props) {
	const dialog = useRef<HTMLDialogElement>(null);
	const { data: history } = useQuery(publicationsQuery);

	useEffect(() => dialog.current?.showModal(), []);

	function publish(note: string) {
		dialog.current?.close();
		onPublish(note);
	}

	return (
		<dialog className={styles.dialog} ref={dialog} aria-label={ui.publish.heading(pages.length)} onClose={onClose}>
			<h1 className={styles.heading}>{ui.publish.heading(pages.length)}</h1>
			<ul className={styles.pages}>
				{pages.map((page) => (
					<PageChanges key={page.id} page={page} initiallyOpen={pages.length === 1} />
				))}
			</ul>
			{detail && <p className={styles.hint}>{detail}</p>}
			<PublishForm
				pages={pages}
				asksForNote={history?.hasLiveStatus ?? false}
				onPublish={publish}
				onCancel={() => dialog.current?.close()}
			/>
		</dialog>
	);
}

/** Only an open page asks for its two versions, since a publication can hold many pages. */
function PageChanges({ page, initiallyOpen }: { page: PublishedDraft; initiallyOpen: boolean }) {
	const [open, setOpen] = useState(initiallyOpen);

	return (
		<li className={styles.page}>
			<details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
				<summary className={styles.name}>{page.name}</summary>
				<div className={styles.changes}>{open && <UnpublishedChanges page={page} />}</div>
			</details>
		</li>
	);
}

interface FormProps {
	pages: PublishedDraft[];
	/** A local folder keeps no history, so a note would be lost. */
	asksForNote: boolean;
	onPublish(note: string): void;
	onCancel(): void;
}

function PublishForm({ pages, asksForNote, onPublish, onCancel }: FormProps) {
	const [typed, setTyped] = useState<string>();
	const query = new URLSearchParams(pages.map(({ id }) => ["page", id]));
	const suggestion = useQuery({
		queryKey: ["publication-note", query.toString()],
		queryFn: () => request<{ note: string | null }>("publication-note?" + query),
		enabled: asksForNote,
		retry: false,
		gcTime: 0,
	});

	const suggested = suggestion.data?.note;
	const note = typed ?? suggested ?? "";

	function submit(event: FormEvent) {
		event.preventDefault();
		onPublish(note);
	}

	return (
		<form className={styles.form} onSubmit={submit}>
			{asksForNote && (
				<div className={styles.field}>
					<label className={styles.label}>
						{ui.publish.note}
						<input
							className={styles.control}
							value={note}
							maxLength={LONGEST_NOTE}
							aria-describedby="publish-note-hint"
							onChange={(event) => setTyped(event.target.value)}
						/>
					</label>
					<p className={styles.hint} id="publish-note-hint" role="status">
						{typed === undefined && suggestion.isLoading
							? ui.publish.suggesting
							: typed === undefined && suggested
								? ui.publish.suggested
								: ui.publish.noteHelp}
					</p>
				</div>
			)}
			<div className={styles.actions}>
				<Button type="button" onClick={onCancel}>
					{ui.cancel}
				</Button>
				<Button primary>{ui.publish.publish}</Button>
			</div>
		</form>
	);
}
