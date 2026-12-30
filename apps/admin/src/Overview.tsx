import { Files, PencilLine, Globe } from "@phosphor-icons/react";
import { status, type Page } from "./client";
import styles from "./Overview.module.css";

interface Props {
	/** Missing while the pages load. */
	pages?: Page[];
	onSelect(filter: string): void;
}

export function Overview({ pages, onSelect }: Props) {
	const count = (filter: string) => pages?.filter((item) => !filter || status(item) === filter).length;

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
						<strong>{count(filter) ?? "…"}</strong>
					</button>
				))}
			</div>
			<h2 className={styles.label}>Recent activity</h2>
		</>
	);
}
