import { useState } from "react";
import type { Library, Page } from "./client";
import { Brand } from "./Brand";
import { Eye, House, List, Images, Users, Files, Folder, Key, PaperPlaneTilt, SignOut } from "@phosphor-icons/react";
import { Button } from "./Button";
import styles from "./Sidebar.module.css";

interface Props {
	editing: boolean;
	library?: Library;
	groups: Partial<Record<string, Page[]>>;
	folder?: string;
	view: string;
	navigate(name: string): void;
	setFolder(name?: string): void;
	busy: boolean;
	onImport(): void;
	onBackup(): void;
	onSignOut(): void;
}

export function Sidebar({
	editing,
	library,
	groups,
	folder,
	view,
	navigate,
	setFolder,
	busy,
	onImport,
	onBackup,
	onSignOut,
}: Props) {
	const [expanded, setExpanded] = useState(false);
	return (
		<aside className={styles.sidebar}>
			<header>
				<Brand />
				<button className={styles.menu} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
					<List size={20} />
					Menu
				</button>
			</header>
			<nav data-open={expanded} aria-label="Content" onClick={() => setExpanded(false)}>
				<button aria-current={view === "Dashboard"} onClick={() => navigate("Dashboard")}>
					<House size={18} />
					Dashboard
				</button>
				<button aria-current={view === "Staging"} onClick={() => navigate("Staging")}>
					<Eye size={18} />
					Staging
				</button>
				<button aria-current={view === "Publications"} onClick={() => navigate("Publications")}>
					<PaperPlaneTilt size={18} />
					Publications
				</button>
				<button aria-current={view === "Media"} onClick={() => navigate("Media")}>
					<Images size={18} />
					Media
				</button>
				<button aria-current={view === "Team"} onClick={() => navigate("Team")}>
					<Users size={18} />
					Team
				</button>
				<button aria-current={view === "Pages" && folder === undefined} onClick={() => setFolder(undefined)}>
					<Files size={18} />
					All pages<span>{library && Object.values(groups).flat().length}</span>
				</button>
				{Object.keys(groups)
					.sort()
					.map((name) => (
						<button key={name} aria-current={view === "Pages" && folder === name} onClick={() => setFolder(name)}>
							<Folder size={18} />
							{name || "Root"}
							<span>{groups[name]?.length}</span>
						</button>
					))}
			</nav>
			{!editing && (
				<footer data-open={expanded}>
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
			)}
		</aside>
	);
}
