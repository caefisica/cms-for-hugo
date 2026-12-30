import { useId, useState, type InputHTMLAttributes } from "react";
import type { ModelField } from "./client";
import type { Field, FieldType, FieldValue } from "./frontMatter";
import { fieldHint, fieldLabel } from "./fieldNames";
import { ui } from "./interfaceText";
import styles from "./FieldInput.module.css";

interface Props {
	name: string;
	label?: string;
	hint?: string;
	placeholder?: string;
	required?: boolean;
	field?: Field;
	model?: Pick<ModelField, "type" | "suggestions">;
	busy: boolean;
	onChange(value: FieldValue | null, type: FieldType): void;
}

type InputProps = InputHTMLAttributes<HTMLInputElement>;

interface TypedInputProps extends Omit<InputProps, "value" | "onChange"> {
	value: string;
	onCommit(value: string): void;
}

/**
 * A date or number input reports an empty value while a person is still typing.
 * Keep that state here, and clear the field only when they leave the input empty.
 */
function TypedInput({ value, onCommit, ...props }: TypedInputProps) {
	const [typing, setTyping] = useState<string | null>(null);

	return (
		<input
			{...props}
			value={typing ?? value}
			onChange={(event) => {
				setTyping(event.target.value);
				if (event.target.value) onCommit(event.target.value);
			}}
			onBlur={() => {
				if (typing === "" && value) onCommit("");
				setTyping(null);
			}}
		/>
	);
}

/** Split a Hugo date so that an edit keeps its seconds and time zone. */
function dateParts(value: string) {
	const match = /^(\d{4}-\d{2}-\d{2})(?:[Tt ](\d{2}:\d{2})(.*))?$/.exec(value);
	if (!match) return null;
	const [, day, time, rest = ""] = match;
	return { local: time ? day + "T" + time : day, timed: Boolean(time), rest };
}

interface ListProps {
	label: string;
	values: string[];
	busy: boolean;
	suggestions?: string;
	onChange(values: string[]): void;
}

/** The blank last row adds an item, and clearing a row removes it. */
function ListInput({ label, values, busy, suggestions, onChange }: ListProps) {
	function write(index: number, text: string) {
		const next = [...values];
		next[index] = text;
		onChange(next);
	}

	return (
		<fieldset className={styles.list}>
			<legend className={styles.label}>{label}</legend>
			{[...values, ""].map((value, index) => (
				<input
					key={index}
					className={styles.control}
					aria-label={index < values.length ? label + " " + (index + 1) : ui.settings.addTo(label.toLowerCase())}
					list={suggestions}
					placeholder={index < values.length ? undefined : ui.settings.addAnother}
					readOnly={busy}
					value={value}
					onChange={(event) => write(index, event.target.value)}
					onBlur={() => values.includes("") && onChange(values.filter(Boolean))}
				/>
			))}
		</fieldset>
	);
}

export function FieldInput({
	name,
	label = fieldLabel(name),
	hint = fieldHint(name),
	placeholder,
	required,
	field,
	model,
	busy,
	onChange,
}: Props) {
	const id = useId();

	const modelType = model?.type === "long" ? "text" : model?.type;
	const type = field && field.value !== null ? field.type : (modelType ?? "text");
	const value = field?.value ?? null;
	const text = value === null ? "" : String(value);

	const suggestions = model?.suggestions ?? [];
	const listId = suggestions.length ? id + "-suggestions" : undefined;
	const options = listId && (
		<datalist id={listId}>
			{suggestions.map((suggestion) => (
				<option key={suggestion} value={suggestion} />
			))}
		</datalist>
	);

	if (type === "boolean") {
		return (
			<label className={styles.toggle}>
				<input
					type="checkbox"
					className={styles.checkbox}
					checked={value === true}
					onChange={(event) => !busy && onChange(event.target.checked, "boolean")}
				/>
				{label}
			</label>
		);
	}

	if (type === "list") {
		return (
			<div className={styles.field}>
				<ListInput
					label={label}
					values={Array.isArray(value) ? value : []}
					busy={busy}
					suggestions={listId}
					onChange={(values) => onChange(values, "list")}
				/>
				{options}
			</div>
		);
	}

	const shared = {
		id,
		className: styles.control,
		placeholder,
		required,
		readOnly: busy,
		"aria-describedby": hint && id + "-hint",
	};
	const date = type === "date" ? dateParts(text) : null;

	function control() {
		if (type === "date" && (date || !text)) {
			return (
				<TypedInput
					{...shared}
					type={date?.timed ? "datetime-local" : "date"}
					value={date?.local ?? ""}
					onCommit={(local) => onChange(local ? local + (date?.rest ?? "") : null, "date")}
				/>
			);
		}
		if (type === "number") {
			return (
				<TypedInput
					{...shared}
					type="number"
					step="any"
					value={text}
					onCommit={(number) => onChange(number ? Number(number) : null, "number")}
				/>
			);
		}
		if (listId) {
			return (
				<input {...shared} list={listId} value={text} onChange={(event) => onChange(event.target.value, "text")} />
			);
		}
		return (
			<textarea
				{...shared}
				rows={model?.type === "long" ? 3 : 1}
				value={text}
				onKeyDown={(event) => event.key === "Enter" && model?.type === "text" && event.preventDefault()}
				onChange={(event) => onChange(event.target.value, "text")}
			/>
		);
	}

	return (
		<div className={styles.field}>
			<label className={styles.label} htmlFor={id}>
				{label}
			</label>
			{hint && (
				<small className={styles.hint} id={id + "-hint"}>
					{hint}
				</small>
			)}
			{control()}
			{options}
		</div>
	);
}
