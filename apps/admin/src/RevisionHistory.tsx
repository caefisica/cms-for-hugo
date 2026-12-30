import { fullTime } from "./Ago";
import type { Document } from "./client";
import { ui } from "./interfaceText";
import styles from "./RevisionHistory.module.css";

interface Props {
	page: Document;
	busy: boolean;
	onCompare(id: string): void;
}

/** Every saved version, newest first. Choosing one compares it with the open draft. */
export function RevisionHistory({ page, busy, onCompare }: Props) {
	return (
		<details className={styles.history}>
			<summary className={styles.summary}>
				{ui.history.heading} ({page.history.length})
			</summary>
			<ul className={styles.versions} aria-label={ui.history.heading}>
				{page.history.map(({ id, created, editors }) => (
					<li key={id} className={styles.version}>
						{id === page.draft ? (
							<span className={styles.time}>{fullTime(created)}</span>
						) : (
							<button className={styles.open} disabled={busy} onClick={() => onCompare(id)}>
								{fullTime(created)}
							</button>
						)}
						<small className={styles.detail}>
							{[id === page.draft && ui.history.current, id === page.live && ui.history.published, ...editors]
								.filter(Boolean)
								.join(" · ")}
						</small>
					</li>
				))}
			</ul>
		</details>
	);
}
