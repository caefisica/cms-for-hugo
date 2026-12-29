import type { Library, Page } from "./client";
import { Brand } from "./Brand";
import { Files, Folder, Key, SignOut } from "@phosphor-icons/react";
import { Button } from "./Button";
import styles from "./Sidebar.module.css";

interface Props {
	library?: Library;
	groups: Partial<Record<string, Page[]>>;
	folder?: string;
	setFolder(name?: string): void;
	busy: boolean;
	onImport(): void;
	onBackup(): void;
	onSignOut(): void;
}

export function Sidebar({ library, groups, folder, setFolder, busy, onImport, onBackup, onSignOut }: Props) {
	return (
		<aside className={styles.sidebar}>
			<Brand />
			<nav aria-label="Content">
				<button aria-current={folder === undefined} onClick={() => setFolder(undefined)}>
					<Files size={18} />
					All pages<span>{library?.pages.length}</span>
				</button>
				{Object.keys(groups)
					.sort()
					.map((name) => (
						<button key={name} aria-current={folder === name} onClick={() => setFolder(name)}>
							<Folder size={18} />
							{name || "Root"}
							<span>{groups[name]?.length}</span>
						</button>
					))}
			</nav>
			<footer>
				{library?.canImport && (
					<Button disabled={busy} onClick={onImport}>
						Import from Hugo
					</Button>
				)}
				<button disabled={busy} onClick={onBackup}>
					<Key size={18} />
					Add passkey
				</button>
				<button disabled={busy} onClick={onSignOut}>
					<SignOut size={18} />
					Sign out
				</button>
			</footer>
		</aside>
	);
}
