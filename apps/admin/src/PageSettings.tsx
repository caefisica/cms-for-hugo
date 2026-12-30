import type { ReactNode } from "react";
import { Schedule } from "./Schedule";
import { BundleResources } from "./BundleResources";
import { Button } from "./Button";
import type { Document } from "./client";
import styles from "./PageSettings.module.css";

interface Props {
	draft: Document;
	busy: boolean;
	dirty: boolean;
	/** The page's fields, when they are not already in the main column. */
	children?: ReactNode;
	onClose(): void;
	onUpload(file: File): void;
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
