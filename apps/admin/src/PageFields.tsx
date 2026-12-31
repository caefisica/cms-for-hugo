import { useState } from "react";
import { Button } from "./Button";
import type { PageModel } from "./client";
import { FieldInput } from "./FieldInput";
import { fieldLabel } from "./fieldNames";
import type { frontMatter } from "./frontMatter";
import { ui } from "./interfaceText";
import styles from "./PageFields.module.css";

type FrontMatter = NonNullable<ReturnType<typeof frontMatter>>;

interface Props {
	meta: FrontMatter;
	model?: PageModel;
	busy: boolean;
	/** The fields that a person edits on the page itself, when the page is in view. */
	onPage?: string[];
	onChange(source: string): void;
	onSource(): void;
}

/**
 * The title and the description have a place of their own.
 * The last update comes from the page's history, so a date that a person types would be wrong later.
 */
const LEFT_OUT = ["title", "description", "lastmod"];

/** Fields this page or most similar pages fill in come first. The rest stay one click away. */
function arrange(meta: FrontMatter, model?: PageModel) {
	const similar = new Map(model?.fields.map((field) => [field.name, field]));
	const names = new Set([...similar.keys(), ...meta.fields.keys()]);
	for (const name of LEFT_OUT) names.delete(name);

	const main: string[] = [];
	const more: string[] = [];
	for (const name of names) {
		const field = similar.get(name);
		const structure = (meta.fields.get(name)?.type ?? field?.type) === "structure";
		if (structure && !meta.fields.has(name)) continue;

		const common = field && model && field.pages >= model.pages / 2;
		const useful = meta.fields.has(name) || common;
		(useful && !field?.constant && !structure ? main : more).push(name);
	}
	return { main, more };
}

export function PageFields({ meta, model, busy, onPage = [], onChange, onSource }: Props) {
	// Arranged once, so a field never moves while someone edits it.
	const [{ main, more }] = useState(() => arrange(meta, model));
	const restored = [...meta.fields.keys()].filter((name) => ![...main, ...more, ...LEFT_OUT].includes(name));

	const inForm = (name: string) => !onPage.includes(name);
	const moreInForm = more.filter(inForm);
	// A page can show another field, such as a headline, where the title would be.
	const titleHidden = onPage.length > 0 && !onPage.includes("title");

	function input(name: string) {
		const field = meta.fields.get(name);
		if (field?.type === "structure") {
			return (
				<div key={name} className={styles.structure}>
					<span>{fieldLabel(name)}</span>
					<Button onClick={onSource} aria-label={ui.settings.editFieldInSource(fieldLabel(name))}>
						{ui.settings.editInSource}
					</Button>
				</div>
			);
		}
		return (
			<FieldInput
				key={name}
				name={name}
				field={field}
				model={model?.fields.find((item) => item.name === name)}
				busy={busy}
				onChange={(value, type) => onChange(meta.set(name, value, type))}
			/>
		);
	}

	return (
		<div className={styles.fields}>
			{onPage.length > 0 && <p className={styles.onPage}>{ui.settings.onPage(onPage.map(fieldLabel))}</p>}
			{titleHidden && (
				<FieldInput
					name="title"
					hint={ui.settings.titleHint}
					field={meta.fields.get("title")}
					busy={busy}
					onChange={(value, type) => onChange(meta.set("title", value, type))}
				/>
			)}
			{[...main, ...restored].filter(inForm).map(input)}
			{moreInForm.length > 0 && (
				<details>
					<summary>{ui.settings.moreFields}</summary>
					<div className={styles.fields}>{moreInForm.map(input)}</div>
				</details>
			)}
		</div>
	);
}
