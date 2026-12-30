import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent, type RefObject } from "react";
import { Button } from "./Button";
import type { ContentLanguage, Page, PageModel } from "./client";
import {
	blankDraft,
	kindDraft,
	kindFolders,
	kindLabel,
	pageKinds,
	pageSlug,
	wholeSite,
	type NewPageDraft,
} from "./pageKinds";
import { ui } from "./interfaceText";
import styles from "./NewPage.module.css";

const otherKind = "other";

interface FormProps {
	models: PageModel[];
	pages: Page[];
	languages: ContentLanguage[];
	browsedLanguage: string;
	onCreate(draft: NewPageDraft): Promise<void>;
	onCancel(): void;
}

interface Props extends Omit<FormProps, "onCancel"> {
	dialog: RefObject<HTMLDialogElement | null>;
}

export function NewPage({ dialog, ...form }: Props) {
	const [closed, setClosed] = useState(0);

	return (
		<dialog className={styles.dialog} ref={dialog} aria-label={ui.shell.newPage} onClose={() => setClosed(closed + 1)}>
			<NewPageForm key={closed} {...form} onCancel={() => dialog.current?.close()} />
		</dialog>
	);
}

function localDate() {
	const now = new Date();
	const parts = [now.getFullYear(), now.getMonth() + 1, now.getDate()];
	return parts.map((part) => String(part).padStart(2, "0")).join("-");
}

function NewPageForm({ models, pages, languages, browsedLanguage, onCreate, onCancel }: FormProps) {
	const create = useMutation({ mutationFn: onCreate });
	const busy = create.isPending;
	const kinds = pageKinds(models);
	const [chosenLanguage, setChosenLanguage] = useState<string>();
	const [chosenKind, setChosenKind] = useState("");
	const [folder, setFolder] = useState("");
	const [heading, setHeading] = useState("");
	const [customSlug, setCustomSlug] = useState<string | null>(null);
	const [path, setPath] = useState("");

	const languageCode = chosenLanguage ?? browsedLanguage;
	const language = languages.find(({ code }) => code === languageCode) ?? languages[0] ?? wholeSite;
	const kind = kinds.length ? chosenKind : otherKind;
	const model = kinds.find(({ id }) => id === kind);
	const folders = model ? kindFolders(model, pages, language) : [];
	const slug = customSlug ?? pageSlug(heading);

	function chooseKind(id: string) {
		const chosen = kinds.find((item) => item.id === id);
		const places = chosen ? kindFolders(chosen, pages, language) : [];
		setChosenKind(id);
		setFolder(places.length === 1 ? places[0].path : "");
	}

	function submit(event: FormEvent) {
		event.preventDefault();
		create.mutate(
			model ? kindDraft(model, language, folder, slug, heading, localDate()) : blankDraft(language, path, heading),
		);
	}

	return (
		<form className={styles.form} onSubmit={submit}>
			<h1 className={styles.heading}>{ui.shell.newPage}</h1>

			{languages.length > 1 && (
				<label className={styles.field}>
					{ui.newPage.language}
					<select
						className={styles.control}
						value={language.code}
						onChange={(event) => setChosenLanguage(event.target.value)}
					>
						{languages.map(({ code, name }) => (
							<option key={code} value={code}>
								{name}
							</option>
						))}
					</select>
				</label>
			)}

			{kinds.length > 0 && (
				<label className={styles.field}>
					{ui.newPage.kind}
					<select className={styles.control} value={kind} required onChange={(event) => chooseKind(event.target.value)}>
						<option value="" disabled>
							{ui.newPage.chooseKind}
						</option>
						{kinds.map((item) => (
							<option key={item.id} value={item.id}>
								{kindLabel(item, pages, language)}
							</option>
						))}
						<option value={otherKind}>{ui.newPage.otherKind}</option>
					</select>
					{model?.example && <span className={styles.hint}>{ui.like(model.example)}</span>}
				</label>
			)}

			{folders.length > 1 && (
				<label className={styles.field}>
					{ui.newPage.section}
					<select
						className={styles.control}
						value={folder}
						required
						onChange={(event) => setFolder(event.target.value)}
					>
						<option value="" disabled>
							{ui.newPage.chooseSection}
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
				{ui.newPage.title}
				<input
					className={styles.control}
					value={heading}
					required
					onChange={(event) => setHeading(event.target.value)}
				/>
			</label>

			{model && (
				<label className={styles.field}>
					{ui.newPage.slug}
					<input
						className={styles.control}
						value={slug}
						required
						pattern="[\p{L}\p{N}_][\p{L}\p{N}_.\-]*"
						title={ui.newPage.slugRule}
						onChange={(event) => setCustomSlug(event.target.value)}
					/>
				</label>
			)}

			{kind === otherKind && (
				<label className={styles.field}>
					{ui.newPage.path(language.folder)}
					<input
						className={styles.control}
						value={path}
						placeholder={"blog/my-page/index" + language.suffix + ".md"}
						required
						pattern=".+[.]md"
						title={ui.newPage.pathRule}
						onChange={(event) => setPath(event.target.value)}
					/>
				</label>
			)}

			{create.error && <p role="alert">{create.error.message}</p>}
			<div className={styles.actions}>
				<Button type="button" onClick={onCancel}>
					{ui.cancel}
				</Button>
				<Button primary disabled={busy}>
					{ui.newPage.create}
				</Button>
			</div>
		</form>
	);
}
