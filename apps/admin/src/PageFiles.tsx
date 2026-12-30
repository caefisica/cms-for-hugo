import type { Document } from "./client";
import { Button } from "./Button";
import { FileUpload } from "./FileUpload";
import { ui } from "./interfaceText";
import styles from "./PageFiles.module.css";

interface Props {
	draft: Document;
	busy: boolean;
	onUpload(file: File): Promise<unknown>;
	onChange(doc: Document): void;
}

export function PageFiles({ draft, busy, onUpload, onChange }: Props) {
	const { path, bundle, resources, siteFiles } = draft;
	const attached = new Set(resources.map(({ filename }) => filename));
	const others = siteFiles.filter((name) => !attached.has(name));

	function detach(id: string) {
		if (!busy) onChange({ ...draft, resources: resources.filter((file) => file.id !== id) });
	}

	return (
		<section className={styles.files} aria-label={ui.files.label}>
			<FileUpload
				label={ui.files.add}
				busy={busy}
				onUpload={async (file) => {
					await onUpload(file);
				}}
			/>
			{!bundle && <small>{ui.files.shared(path.slice(0, path.lastIndexOf("/")))}</small>}
			{resources.map(({ id, filename }) => (
				<div key={id} className={styles.file}>
					<span className={styles.name}>
						{filename}
						{siteFiles.includes(filename) && <small>{ui.files.replaces}</small>}
					</span>
					<Button type="button" aria-label={ui.files.removeFile(filename)} onClick={() => detach(id)}>
						{ui.files.remove}
					</Button>
				</div>
			))}
			{others.length > 0 && (
				<details>
					<summary className={styles.summary}>{ui.files.onSite(others.length)}</summary>
					<ul className={styles.list}>
						{others.map((name) => (
							<li key={name}>{name}</li>
						))}
					</ul>
				</details>
			)}
		</section>
	);
}
