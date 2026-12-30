import type { ReactNode } from "react";
import { Schedule } from "./Schedule";
import { Button } from "./Button";
import { PageFiles } from "./PageFiles";
import type { Document } from "./client";
import styles from "./PageSettings.module.css";

interface Props {
	draft: Document;
	busy: boolean;
	dirty: boolean;
	/** The page's fields, when they are not already in the main column. */
	children?: ReactNode;
	onClose(): void;
	onUpload(file: File): Promise<unknown>;
	onChange(doc: Document): void;
}

export function PageSettings({ draft, busy, dirty, children, onClose, onUpload, onChange }: Props) {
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
			{children}
			<PageFiles draft={draft} busy={busy} onUpload={onUpload} onChange={onChange} />
		</aside>
	);
}
