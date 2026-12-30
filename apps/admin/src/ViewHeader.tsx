import { Plus } from "@phosphor-icons/react";
import { Button } from "./Button";
import { useWorkspace } from "./workspaceContext";
import { ui } from "./interfaceText";
import styles from "./ViewHeader.module.css";

interface Props {
	title: string;
	count?: number;
	/** Offers a new page, in the views that lead to pages. */
	create?: boolean;
}

export function ViewHeader({ title, count, create }: Props) {
	const { busy, startPage } = useWorkspace();

	return (
		<header className={styles.header}>
			<h1 className={styles.title}>
				{title}
				{count !== undefined && <span className={styles.count}>{count}</span>}
			</h1>
			{create && (
				<Button primary disabled={busy} onClick={startPage}>
					<Plus size={16} weight="bold" />
					{ui.shell.newPage}
				</Button>
			)}
		</header>
	);
}
