import type { Document } from "./client";
import { Button } from "./Button";
import { FileUpload } from "./FileUpload";
import styles from "./PageFiles.module.css";

interface Props {
	draft: Document;
	busy: boolean;
	onUpload(file: File): Promise<unknown>;
	onChange(doc: Document): void;
}

export function PageFiles({ draft, busy, onUpload, onChange }: Props) {
	const { path, resources, siteFiles } = draft;
	const attached = new Set(resources.map(({ filename }) => filename));
	const others = siteFiles.filter((name) => !attached.has(name));

	function detach(id: string) {
		if (!busy) onChange({ ...draft, resources: resources.filter((file) => file.id !== id) });
	}

	return (
		<section className={styles.files} aria-label="Page files">
			<FileUpload
				label="Add a file to this page"
				busy={busy}
				onUpload={async (file) => {
					await onUpload(file);
				}}
			/>
			{!/\/_?index\.md$/.test(path) && (
				<small>This page shares its folder, {path.slice(0, path.lastIndexOf("/"))}, with other pages.</small>
			)}
			{resources.map(({ id, filename }) => (
				<div key={id} className={styles.file}>
					<span className={styles.name}>
						{filename}
						{siteFiles.includes(filename) && <small>Replaces the file on the site</small>}
					</span>
					<Button type="button" aria-label={"Remove " + filename} onClick={() => detach(id)}>
						Remove
					</Button>
				</div>
			))}
			{others.length > 0 && (
				<details>
					<summary className={styles.summary}>Files on the site ({others.length})</summary>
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
