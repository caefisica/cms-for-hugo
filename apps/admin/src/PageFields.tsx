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
	onChange(source: string): void;
	onSource(): void;
}

/** Fields this page or most similar pages fill in come first. The rest stay one click away. */
function arrange(meta: FrontMatter, model?: PageModel) {
	const similar = new Map(model?.fields.map((field) => [field.name, field]));
	const names = new Set([...similar.keys(), ...meta.fields.keys()]);
	// These two have a place of their own beside the fields.
	names.delete("title");
	names.delete("description");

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

export function PageFields({ meta, model, busy, onChange, onSource }: Props) {
	// Arranged once, so a field never moves while someone edits it.
	const [{ main, more }] = useState(() => arrange(meta, model));
	const restored = [...meta.fields.keys()].filter((name) => ![...main, ...more, "title", "description"].includes(name));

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
			{[...main, ...restored].map(input)}
			{more.length > 0 && (
				<details>
					<summary>{ui.settings.moreFields}</summary>
					<div className={styles.fields}>{more.map(input)}</div>
				</details>
			)}
		</div>
	);
}
