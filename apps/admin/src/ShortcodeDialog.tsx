import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ShortcodeTag } from "@cms-for-hugo/hugo/shortcode";
import { Button } from "./Button";
import type { ShortcodeModel, ShortcodeParamModel } from "./client";
import { FieldInput } from "./FieldInput";
import { FileUpload } from "./FileUpload";
import { fieldLabel } from "./fieldNames";
import { shortcodeParams, shortcodeParamsFrom, shortcodeValues } from "./shortcodeForm";
import { ui } from "./interfaceText";
import styles from "./ShortcodeDialog.module.css";

interface Props {
	models: ShortcodeModel[];
	/** The tag to edit. */
	tag?: ShortcodeTag;
	/** The shortcode to insert. Without this or a tag, a person first picks one. */
	model?: ShortcodeModel;
	/** The selected text, which a shortcode that wraps text can take in. */
	selected: string;
	files: string[];
	busy: boolean;
	/** Attach a file and return its name, or nothing if the person cancels. */
	onUpload(file: File): Promise<string | undefined>;
	onSubmit(tag: ShortcodeTag, model?: ShortcodeModel, inner?: string): void;
	onClose(): void;
}

export function ShortcodeDialog({ models, tag, model, selected, files, busy, onUpload, onSubmit, onClose }: Props) {
	const dialog = useRef<HTMLDialogElement>(null);
	const [picked, setPicked] = useState(model);
	const name = tag?.name ?? picked?.name;
	const verb = tag ? ui.canvas.edit : ui.canvas.insert;
	const heading = name ? verb(fieldLabel(name).toLowerCase()) : ui.canvas.insertBlock;

	useEffect(() => dialog.current?.showModal(), []);

	function submit(result: ShortcodeTag, model?: ShortcodeModel, inner?: string) {
		// The text cannot take focus while the dialog is open.
		dialog.current?.close();
		onSubmit(result, model, inner);
	}

	function pick(model: ShortcodeModel) {
		if (model.params.length || model.wraps) setPicked(model);
		else submit({ name: model.name, percent: model.percent, params: [] }, model);
	}

	return (
		<dialog ref={dialog} className={styles.dialog} aria-label={heading} onClose={onClose}>
			<h1 className={styles.heading}>{heading}</h1>
			{name ? (
				<ShortcodeForm
					key={name}
					name={name}
					model={tag ? models.find((model) => model.name === name) : picked}
					tag={tag}
					selected={selected}
					files={files}
					busy={busy}
					onUpload={onUpload}
					onSubmit={submit}
					onCancel={() => dialog.current?.close()}
				/>
			) : (
				<>
					<ul className={styles.choices}>
						{models.map((model) => (
							<li key={model.name}>
								<button type="button" className={styles.choice} onClick={() => pick(model)}>
									{fieldLabel(model.name)}
									<Example params={model.params} />
								</button>
							</li>
						))}
					</ul>
					<Button type="button" onClick={() => dialog.current?.close()}>
						{ui.cancel}
					</Button>
				</>
			)}
		</dialog>
	);
}

/** Remind a person what the shortcode is for. "true" would not. */
function Example({ params }: { params: ShortcodeParamModel[] }) {
	const example = params.find(({ type, example }) => type !== "boolean" && /\p{L}/u.test(example))?.example;
	return example && <span className={styles.example}>{ui.like(example)}</span>;
}

interface FormProps extends Pick<Props, "tag" | "selected" | "files" | "busy" | "onUpload" | "onSubmit"> {
	name: string;
	model?: ShortcodeModel;
	onCancel(): void;
}

function ShortcodeForm({ name, model, tag, selected, files, busy, onUpload, onSubmit, onCancel }: FormProps) {
	const params = shortcodeParams(model, tag);
	const [values, setValues] = useState(() => shortcodeValues(tag));
	const [inner, setInner] = useState(selected);
	const wraps = !tag && model?.wraps;

	function submit(event: FormEvent) {
		event.preventDefault();
		if (busy) return;
		const percent = tag?.percent ?? model?.percent ?? false;
		const result = { name, percent, params: shortcodeParamsFrom(params, values, tag) };
		onSubmit(result, model, wraps ? inner : undefined);
	}

	function label(param: ShortcodeParamModel) {
		if (!param.positional) return fieldLabel(param.name);
		return params.length > 1 ? ui.shortcode.value + " " + (Number(param.name) + 1) : ui.shortcode.value;
	}

	return (
		<form className={styles.form} onSubmit={submit}>
			{params.map((param) => {
				const { name, type, example, suggestions } = param;
				const value = values[name];
				const boolean = type === "boolean" && (value === undefined || value === "true" || value === "false");
				const field = (
					<FieldInput
						key={name}
						name={name}
						label={label(param)}
						hint={type === "file" ? ui.shortcode.fileHint : undefined}
						placeholder={example}
						required={param.required}
						busy={busy}
						field={
							value === undefined
								? undefined
								: { type: boolean ? "boolean" : "text", value: boolean ? value === "true" : value }
						}
						model={{
							type: type === "file" || (type === "boolean" && !boolean) ? "text" : type,
							suggestions: type === "file" ? [...new Set([...files, ...suggestions])] : boolean ? [] : suggestions,
						}}
						onChange={(next) => setValues({ ...values, [name]: next === null ? "" : String(next) })}
					/>
				);
				if (type !== "file") return field;

				return (
					<div key={name} className={styles.fileField}>
						{field}
						<FileUpload
							label={ui.shortcode.upload}
							busy={busy}
							onUpload={async (file) => {
								const filename = await onUpload(file);
								if (filename) setValues((values) => ({ ...values, [name]: filename }));
							}}
						/>
					</div>
				);
			})}
			{wraps && (
				<FieldInput
					name="inner"
					label={ui.shortcode.inside}
					busy={busy}
					required
					field={{ type: "text", value: inner }}
					model={{ type: "long", suggestions: [] }}
					onChange={(next) => setInner(String(next ?? ""))}
				/>
			)}
			{!params.length && !wraps && <p>{ui.shortcode.noSettings}</p>}
			<div className={styles.actions}>
				<Button type="button" onClick={onCancel}>
					{ui.cancel}
				</Button>
				<Button primary disabled={busy}>
					{tag ? ui.shortcode.update : ui.shortcode.insert}
				</Button>
			</div>
		</form>
	);
}
