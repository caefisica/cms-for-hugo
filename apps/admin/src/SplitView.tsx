import type { ReactNode } from "react";
import styles from "./SplitView.module.css";

export function SplitView({ busy, children }: { busy: boolean; children: ReactNode }) {
	return (
		<main aria-busy={busy} className={styles.split}>
			{children}
		</main>
	);
}
