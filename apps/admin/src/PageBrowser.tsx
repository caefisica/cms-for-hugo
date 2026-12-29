import { useState } from "react";
import { status, title, type Library } from "./client";
import { Sidebar } from "./Sidebar";
import { Plus } from "@phosphor-icons/react";
import { Button } from "./Button";
import styles from "./PageBrowser.module.css";

interface Props {
	library?: Library;
	message: string;
	onSignOut(): void;
	onBackup(): void;
	busy: boolean;

	onOpen(id: string): void;
	onCreate(): void;
	onImport(): void;
}

export function PageBrowser({ library, message, onBackup, onSignOut, busy, onOpen, onCreate, onImport }: Props) {
	const [query, setQuery] = useState("");
	const [filter, setFilter] = useState("");
	const [folder, setFolder] = useState<string>();
	const groups = Object.groupBy(library?.pages ?? [], (page) => page.path.slice(8).split("/").slice(0, -1)[0] ?? "");
	const scoped = folder === undefined ? library?.pages : groups[folder];
	const pages =
		scoped?.filter(
			(item) =>
				(title(item) + " " + item.path).toLowerCase().includes(query.toLowerCase()) &&
				(!filter || status(item) === filter),
		) ?? [];

	return (
		<div className={styles.layout}>
			<Sidebar
				library={library}
				groups={groups}
				folder={folder}
				setFolder={setFolder}
				busy={busy}
				onImport={onImport}
				onBackup={onBackup}
				onSignOut={onSignOut}
			/>
			<div className={styles.collection}>
				<header>
					<h1>{folder === undefined ? "All pages" : folder || "Root"}</h1>
					<Button primary disabled={busy} onClick={onCreate}>
						<Plus size={16} />
						New page
					</Button>
				</header>
				<p role="status">{busy ? "Working…" : message}</p>
				<section className={styles.tools}>
					<input
						type="search"
						aria-label="Search by title or path"
						placeholder="Search by title or path"
						value={query}
						onChange={(event) => setQuery(event.target.value)}
					/>
					<select aria-label="Status" value={filter} onChange={(event) => setFilter(event.target.value)}>
						<option value="">All statuses</option>
						{["Published", "Draft", "Changes", "Hugo draft", "Check source"].map((label) => (
							<option key={label}>{label}</option>
						))}
					</select>
				</section>
				<nav className={styles.list} aria-label="Pages">
					<div className={styles.item}>
						<span>Title</span>
						<span>Status</span>
						<span>Updated</span>
					</div>
					{pages.map((item) => (
						<button
							className={styles.item}
							key={item.id}
							disabled={busy}

							onClick={() => onOpen(item.id)}
						>
							<span>
								{title(item)}
								<small>{item.path.slice(8)}</small>
							</span>
							<span className={styles.badge} data-status={status(item)}>
								{status(item)}
							</span>
							<span>{item.updated && new Date(item.updated).toLocaleDateString()}</span>
						</button>
					))}
					{library && !pages.length && <p>{library.pages.length ? "No matching pages" : "No pages yet"}</p>}
				</nav>
			</div>
		</div>
	);
}
