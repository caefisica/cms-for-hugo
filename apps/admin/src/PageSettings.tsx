import { Schedule } from "./Schedule";
import { BundleResources } from "./BundleResources";
import { Button } from "./Button";
import type { Document } from "./client";
import type { frontMatter } from "./frontMatter";
import styles from "./PageSettings.module.css";

interface Props {
	draft: Document;
	meta: ReturnType<typeof frontMatter>;
	busy: boolean;
	dirty: boolean;
	source: boolean;
	onClose(): void;
	onUpload(file: File): void;
	onChange(doc: Document): void;
}

export function PageSettings({ draft, meta, busy, dirty, source, onClose, onUpload, onChange }: Props) {
	const update = (text: string) => onChange({ ...draft, source: text });

	return (
		<aside className={styles.settings}>
			<header>
				<h2>Page settings</h2>
				<Button onClick={onClose} aria-label="Close settings">
					×
				</Button>
			</header>
			<small>{draft.path}</small>
			<Schedule page={draft} disabled={busy || dirty} />
			{meta &&
				Array.from(meta.fields, ([name, field]) => {
					if (name === "title") return null;
					return (
						<label key={name}>
							{name}
							{typeof field.value === "boolean" ? (
								<input
									type="checkbox"
									disabled={busy || source}
									checked={field.value}
									onChange={(event) => update(meta.change(field, event.target.checked))}
								/>
							) : (
								<textarea
									rows={field.value.length > 50 ? 4 : 1}
									readOnly={busy || source}
									value={field.value}
									onChange={(event) => update(meta.change(field, event.target.value))}
								/>
							)}
						</label>
					);
				})}
			<small>Edit additional fields in Source.</small>
			{/\/_?index\.md$/.test(draft.path) && (
				<BundleResources
					busy={busy}
					resources={draft.resources}
					onUpload={onUpload}
					onDetach={(id) => onChange({ ...draft, resources: draft.resources.filter((file) => file.id !== id) })}
				/>
			)}
		</aside>
	);
}
