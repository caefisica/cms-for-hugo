import { X } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Button } from "./Button";
import type { Document } from "./client";
import { PageFiles } from "./PageFiles";
import { RevisionHistory } from "./RevisionHistory";
import { Schedule } from "./Schedule";
import { ui } from "./interfaceText";
import styles from "./PageSettings.module.css";

interface Props {
	/** The page as it was last saved. */
	page: Document;
	draft: Document;
	busy: boolean;
	dirty: boolean;
	/** The page's fields, when they are not already in the main column. */
	children?: ReactNode;
	onClose(): void;
	onUpload(file: File): Promise<unknown>;
	onChange(doc: Document): void;
	onCompare(revision: string): void;
}

export function PageSettings({ page, draft, busy, dirty, children, onClose, onUpload, onChange, onCompare }: Props) {
	return (
		<aside className={styles.settings} aria-label={ui.settings.heading}>
			<div className={styles.panel}>
				<header className={styles.header}>
					<h2 className={styles.heading}>{ui.settings.heading}</h2>
					<Button icon onClick={onClose} aria-label={ui.settings.close}>
						<X size={16} />
					</Button>
				</header>
				<small className={styles.path}>{draft.path}</small>
				{children}
				<PageFiles draft={draft} busy={busy} onUpload={onUpload} onChange={onChange} />
				<Schedule page={draft} disabled={busy || dirty} />
				<RevisionHistory page={page} busy={busy} onCompare={onCompare} />
			</div>
		</aside>
	);
}
