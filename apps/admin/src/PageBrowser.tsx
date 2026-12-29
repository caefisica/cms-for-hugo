import { useState } from "react";
import { status, type Library } from "./client";
import { Bar } from "./Bar";
import { Button } from "./Button";
import styles from "./PageBrowser.module.css";

interface Props {
	library?: Library;
	selected?: string;
	busy: boolean;
	dirty: boolean;
	onOpen(id: string): void;
	onCreate(): void;
	onImport(): void;
}

export function PageBrowser({ library, selected, busy, dirty, onOpen, onCreate, onImport }: Props) {
	const [query, setQuery] = useState("");
	const [filter, setFilter] = useState("");
	const pages =
		library?.pages.filter(
			(item) => item.path.toLowerCase().includes(query.toLowerCase()) && (!filter || status(item) === filter),
		) ?? [];

	return (
		<aside className={styles.sidebar}>
			<Bar as="header">
				<b>
					<span className={styles.logo}>H</span> CMS for Hugo
				</b>
			</Bar>
			<section className={styles.tools}>
				<Button primary disabled={busy || dirty} onClick={onCreate}>
					＋ New page
				</Button>
				<input
					type="search"
					aria-label="Search paths"
					placeholder="Search paths"
					value={query}
					onChange={(event) => setQuery(event.target.value)}
				/>
				<select aria-label="Status" value={filter} onChange={(event) => setFilter(event.target.value)}>
					<option value="">All pages ({library?.pages.length ?? 0})</option>
					{["Published", "Draft", "Changes"].map((label) => (
						<option key={label}>{label}</option>
					))}
				</select>
			</section>
			<nav className={styles.list} aria-label="Pages">
				{pages.map((item) => (
					<button
						className={styles.item}
						key={item.id}
						disabled={busy}
						aria-current={selected === item.id}
						onClick={() => onOpen(item.id)}
					>
						<span>{item.path.slice(8)}</span>
						<small>{status(item)}</small>
					</button>
				))}
				{library && !pages.length && <p>{library.pages.length ? "No matching pages" : "No pages yet"}</p>}
			</nav>
			{library?.canImport && (
				<Bar as="footer">
					<Button disabled={busy || dirty} onClick={onImport}>
						Import from Hugo
					</Button>
				</Bar>
			)}
		</aside>
	);
}
