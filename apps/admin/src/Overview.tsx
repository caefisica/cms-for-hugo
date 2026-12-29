import { Files, PencilLine, Globe } from "@phosphor-icons/react";
import { status, type Page } from "./client";
import styles from "./Overview.module.css";

export function Overview({ pages, onSelect }: { pages: Page[]; onSelect(filter: string): void }) {
	return (
		<>
			<div className={styles.metrics}>
				{[
					{ label: "All pages", filter: "", Icon: Files },
					{ label: "Drafts", filter: "Draft", Icon: PencilLine },
					{ label: "Published", filter: "Published", Icon: Globe },
				].map(({ label, filter, Icon }) => (
					<button key={label} onClick={() => onSelect(filter)}>
						<Icon size={22} weight="duotone" />
						{label}
						<strong>{filter ? pages.filter((item) => status(item) === filter).length : pages.length}</strong>
					</button>
				))}
			</div>
			<h2 className={styles.label}>Recent activity</h2>
		</>
	);
}
