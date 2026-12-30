import { Link, useNavigate } from "@tanstack/react-router";
import { PageFinder } from "./PageFinder";
import { Overview } from "./Overview";
import { Media } from "./Media";
import { Team } from "./Team";
import { Staging } from "./Staging";
import { Publications } from "./Publications";
import { useEffect, useState } from "react";
import { status, title, type Page, type Library } from "./client";
import { Sidebar } from "./Sidebar";
import { Plus } from "@phosphor-icons/react";
import { Button } from "./Button";
import styles from "./PageBrowser.module.css";

interface Props {
	children: React.ReactNode;
	editing: boolean;
	library?: Library;
	/** Shows only the pages in this language. Empty shows all of them. */
	language: string;
	onLanguage(code: string): void;
	message: string;
	onSignOut(): void;
	onBackup(): void;
	busy: boolean;

	onOpen(id: string): void;
	onCreate(): void;
	onImport(): void;
	onBulk(items: Page[], action: string): void;
}

export function PageBrowser({
	children,
	editing,
	library,
	language,
	onLanguage,
	message,
	onBackup,
	onSignOut,
	busy,
	onOpen,
	onCreate,
	onImport,
	onBulk,
}: Props) {
	const [query, setQuery] = useState("");
	const [filter, setFilter] = useState("");
	const [folder, setFolder] = useState<string>();
	const go = useNavigate();
	function navigate(next: string) {
		if (editing) void go({ to: "/" });
		setView(next);
	}
	const [view, setView] = useState("Dashboard");
	const [sort, setSort] = useState("Updated");
	const [offset, setOffset] = useState(0);
	const [selected, select] = useState<string[]>([]);
	const [saved, setSaved] = useState(() => localStorage.getItem("libraryFilter"));

	function saveFilter() {
		const serialized = JSON.stringify({ query, filter, folder, language, sort });
		localStorage.setItem("libraryFilter", serialized);
		setSaved(serialized);
	}

	function recallFilter() {
		if (!saved) return;
		const preset = JSON.parse(saved);
		collection(preset.folder, preset.filter);
		setQuery(preset.query);
		onLanguage(preset.language ?? "");
		setSort(preset.sort);
	}

	const dashboard = view === "Dashboard";
	const limit = dashboard ? 8 : 20;

	useEffect(() => {
		setOffset(0);
		select([]);
	}, [view, folder, language, sort, query, filter]);

	function collection(name?: string, filter = "") {
		navigate("Pages");
		setFolder(name);
		setFilter(filter);
		setQuery("");
	}

	const languages = library?.languages ?? [];
	const inLanguage = library?.pages.filter((page) => !language || page.language === language) ?? [];
	const groups = Object.groupBy(inLanguage, (page) => page.folder.split("/")[0]);
	const scoped = dashboard ? library?.pages : folder === undefined ? inLanguage : groups[folder];
	const pages =
		scoped?.filter(
			(item) =>
				dashboard ||
				((title(item) + " " + item.path).toLowerCase().includes(query.toLowerCase()) &&
					(!filter || status(item) === filter)),
		) ?? [];

	if (!dashboard && sort === "Title") pages.sort((a, b) => title(a).localeCompare(title(b)));
	if (!dashboard && sort === "Path") pages.sort((a, b) => a.path.localeCompare(b.path));
	const start = offset < pages.length ? offset : 0;
	const visible = pages.slice(start, start + limit);
	const chosen = visible.filter((item) => selected.includes(item.id));
	return (
		<div className={styles.layout}>
			<Sidebar
				library={library}
				groups={groups}
				folder={folder}
				setFolder={collection}
				view={editing ? "Pages" : view}
				editing={editing}
				navigate={navigate}
				busy={busy}
				onImport={onImport}
				onBackup={onBackup}
				onSignOut={onSignOut}
			/>
			{children}
			<div hidden={editing} className={styles.collection}>
				<header>
					<h1>{view !== "Pages" ? view : folder === undefined ? "All pages" : folder || "Root"}</h1>
					<PageFinder pages={library?.pages ?? []} busy={busy} onOpen={onOpen} />
					<Button primary disabled={busy} onClick={onCreate}>
						<Plus size={16} />
						New page
					</Button>
				</header>
				<p role="status">{busy ? "Working…" : message}</p>
				{view === "Media" ? (
					<Media />
				) : view === "Team" ? (
					<Team />
				) : view === "Staging" ? (
					<Staging pages={library?.pages ?? []} />
				) : view === "Publications" ? (
					<Publications pages={library?.pages ?? []} />
				) : (
					<>
						{dashboard ? (
							<Overview pages={library?.pages} onSelect={(value) => collection(undefined, value)} />
						) : (
							<section className={styles.tools}>
								<input
									type="search"
									aria-label="Search by title or path"
									placeholder="Search by title or path"
									value={query}
									onChange={(event) => setQuery(event.target.value)}
								/>
								{languages.length > 1 && (
									<select aria-label="Language" value={language} onChange={(event) => onLanguage(event.target.value)}>
										<option value="">All languages</option>
										{languages.map(({ code, name }) => (
											<option key={code} value={code}>
												{name}
											</option>
										))}
									</select>
								)}
								<select aria-label="Status" value={filter} onChange={(event) => setFilter(event.target.value)}>
									<option value="">All statuses</option>
									{["Published", "Draft", "Changes", "Hugo draft", "Check source"].map((label) => (
										<option key={label}>{label}</option>
									))}
								</select>
								<select aria-label="Sort by" value={sort} onChange={(event) => setSort(event.target.value)}>
									<option>Updated</option>
									<option>Title</option>
									<option>Path</option>
								</select>
								<Button onClick={saveFilter}>Save filter</Button>
								{saved && <Button onClick={recallFilter}>Apply saved filter</Button>}
							</section>
						)}
						{chosen.length > 0 && !dashboard && (
							<section className={styles.tools}>
								{chosen.length} selected
								{["publish", "unpublish"].map((action) => (
									<Button
										key={action}
										disabled={busy}
										onClick={() => {
											if (confirm(action + " " + chosen.length + " selected pages?")) {
												onBulk(chosen, action);
												select([]);
											}
										}}
									>
										{action === "publish" ? "Publish selected" : "Unpublish selected"}
									</Button>
								))}
							</section>
						)}
						<nav className={styles.list} aria-label="Pages">
							<div className={styles.item}>
								<span>Title</span>
								<span>Status</span>
								<span>Updated</span>
							</div>
							{visible.map((item) => (
								<div className={styles.entry} key={item.id}>
									{!dashboard && (
										<input
											type="checkbox"
											aria-label={"Select " + title(item)}
											checked={selected.includes(item.id)}
											onChange={(event) =>
												select(event.target.checked ? [...selected, item.id] : selected.filter((id) => id !== item.id))
											}
										/>
									)}
									<Link className={styles.item} to="/pages/$id" params={{ id: item.id }} disabled={busy}>
										<span>
											{title(item)}
											<small>{item.path.slice(8)}</small>
										</span>
										<span className={styles.badge} data-status={status(item)}>
											{status(item)}
										</span>
										<span>{item.updated && new Date(item.updated).toLocaleDateString()}</span>
									</Link>
								</div>
							))}
							{!library && !message && <p>Loading pages…</p>}
							{library && !pages.length && <p>{library.pages.length ? "No matching pages" : "No pages yet"}</p>}
						</nav>
						{dashboard ? (
							<Button onClick={() => collection()}>View all pages</Button>
						) : (
							pages.length > 0 && (
								<footer className={styles.tools}>
									<span>
										{start + 1}–{start + visible.length} of {pages.length}
									</span>
									<Button
										disabled={!start}
										onClick={() => {
											select([]);
											setOffset(start - limit);
										}}
									>
										Previous
									</Button>
									<Button
										disabled={start + limit >= pages.length}
										onClick={() => {
											select([]);
											setOffset(start + limit);
										}}
									>
										Next
									</Button>
								</footer>
							)
						)}
					</>
				)}
			</div>
		</div>
	);
}
