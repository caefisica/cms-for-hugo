import type { Document } from "./client";
import { Button } from "./Button";
import { Bar } from "./Bar";
import styles from "./PublishBar.module.css";

export type Action = "save" | "publish" | "unpublish" | "delete";
export interface PublishProps {
	busy: boolean;
	dirty: boolean;
	onRestore(id: string): void;
	onAction(action: Action): void;
}

export function PublishBar({ page, busy, dirty, onRestore, onAction }: PublishProps & { page: Document }) {
	return (
		<Bar as="section">
			<select
				className={styles.history}
				aria-label="Revision history"
				disabled={busy}
				value=""
				onChange={(event) => {
					const id = event.target.value;
					if (id) onRestore(id);
				}}
			>
				<option value="">History ({page.history.length})</option>
				{page.history.map((version) => (
					<option key={version.id} value={version.id}>
						{new Date(version.created).toLocaleString()}
						{version.id === page.live ? " · Published" : ""}
					</option>
				))}
			</select>
			{page.live && !page.conflict && (
				<Button disabled={busy || dirty} onClick={() => onAction("unpublish")}>
					Unpublish
				</Button>
			)}
			{!page.live && !page.conflict && (
				<Button disabled={busy} onClick={() => onAction("delete")}>
					Delete draft
				</Button>
			)}
			<Button primary={dirty} disabled={(!dirty && !page.autosave) || busy} onClick={() => onAction("save")}>
				Save draft
			</Button>
			<Button
				primary={!dirty}
				disabled={busy || dirty || page.conflict || page.live === page.draft}
				onClick={() => onAction("publish")}
			>
				Publish
			</Button>
		</Bar>
	);
}
