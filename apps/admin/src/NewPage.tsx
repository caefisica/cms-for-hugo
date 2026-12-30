import { useState, type FormEvent, type RefObject } from "react";
import { Button } from "./Button";
import type { Page, PageModel } from "./client";
import { blankDraft, kindDraft, kindFolders, kindLabel, pageKinds, pageSlug, type NewPageDraft } from "./pageKinds";
import styles from "./NewPage.module.css";

const otherKind = "other";

interface FormProps {
	busy: boolean;
	message: string;
	models: PageModel[];
	pages: Page[];
	onCreate(draft: NewPageDraft): void;
	onCancel(): void;
}

interface Props extends Omit<FormProps, "onCancel"> {
	dialog: RefObject<HTMLDialogElement | null>;
}

export function NewPage({ dialog, ...form }: Props) {
	const [closed, setClosed] = useState(0);

	return (
		<dialog className={styles.dialog} ref={dialog} aria-label="New page" onClose={() => setClosed(closed + 1)}>
			<NewPageForm key={closed} {...form} onCancel={() => dialog.current?.close()} />
		</dialog>
	);
}

function localDate() {
	const now = new Date();
	const parts = [now.getFullYear(), now.getMonth() + 1, now.getDate()];
	return parts.map((part) => String(part).padStart(2, "0")).join("-");
}

function NewPageForm({ busy, message, models, pages, onCreate, onCancel }: FormProps) {
	const kinds = pageKinds(models);
	const [chosenKind, setChosenKind] = useState("");
	const [folder, setFolder] = useState("");
	const [heading, setHeading] = useState("");
	const [customSlug, setCustomSlug] = useState<string | null>(null);
	const [path, setPath] = useState("");

	const kind = kinds.length ? chosenKind : otherKind;
	const model = kinds.find(({ id }) => id === kind);
	const folders = model ? kindFolders(model, pages) : [];
	const slug = customSlug ?? pageSlug(heading);

	function chooseKind(id: string) {
		const chosen = kinds.find((item) => item.id === id);
		const places = chosen ? kindFolders(chosen, pages) : [];
		setChosenKind(id);
		setFolder(places.length === 1 ? places[0].path : "");
	}

	function submit(event: FormEvent) {
		event.preventDefault();
		onCreate(model ? kindDraft(model, folder, slug, heading, localDate()) : blankDraft(path, heading));
	}

	return (
		<form className={styles.form} onSubmit={submit}>
			<h1 className={styles.heading}>New page</h1>

			{kinds.length > 0 && (
				<label className={styles.field}>
					Kind
					<select className={styles.control} value={kind} required onChange={(event) => chooseKind(event.target.value)}>
						<option value="" disabled>
							Choose a kind
						</option>
						{kinds.map((item) => (
							<option key={item.id} value={item.id}>
								{kindLabel(item, pages)}
							</option>
						))}
						<option value={otherKind}>Other</option>
					</select>
					{model?.example && <span className={styles.hint}>Like “{model.example}”</span>}
				</label>
			)}

			{folders.length > 1 && (
				<label className={styles.field}>
					Section
					<select
						className={styles.control}
						value={folder}
						required
						onChange={(event) => setFolder(event.target.value)}
					>
						<option value="" disabled>
							Choose a section
						</option>
						{folders.map((item) => (
							<option key={item.path} value={item.path}>
								{item.label}
							</option>
						))}
					</select>
				</label>
			)}

			<label className={styles.field}>
				Title
				<input
					className={styles.control}
					value={heading}
					required
					onChange={(event) => setHeading(event.target.value)}
				/>
			</label>

			{model && (
				<label className={styles.field}>
					Name in the web address
					<input
						className={styles.control}
						value={slug}
						required
						pattern="[\p{L}\p{N}_][\p{L}\p{N}_.\-]*"
						title="Use letters, numbers, hyphens and dots"
						onChange={(event) => setCustomSlug(event.target.value)}
					/>
				</label>
			)}

			{kind === otherKind && (
				<label className={styles.field}>
					Path inside content/
					<input
						className={styles.control}
						value={path}
						placeholder="blog/my-page/index.md"
						required
						pattern=".+[.]md"
						title="Use a path that ends in .md"
						onChange={(event) => setPath(event.target.value)}
					/>
				</label>
			)}

			{message && <p role="alert">{message}</p>}
			<div className={styles.actions}>
				<Button type="button" onClick={onCancel}>
					Cancel
				</Button>
				<Button primary disabled={busy}>
					Create draft
				</Button>
			</div>
		</form>
	);
}
