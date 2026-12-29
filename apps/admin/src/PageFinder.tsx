import { useEffect, useRef, useState } from "react";
import { MagnifyingGlass } from "@phosphor-icons/react";
import { title, type Page } from "./client";
import styles from "./PageFinder.module.css";

export function PageFinder({ pages, onOpen, busy }: { pages: Page[]; onOpen(id: string): void; busy: boolean }) {
	const dialog = useRef<HTMLDialogElement>(null);
	const [query, setQuery] = useState("");
	const results = pages
		.filter((item) => (title(item) + " " + item.path).toLowerCase().includes(query.toLowerCase()))
		.slice(0, 10);

	useEffect(() => {
		const shortcut = (event: KeyboardEvent) => {
			if (
				(event.ctrlKey || event.metaKey) &&
				event.key.toLowerCase() === "k" &&
				!dialog.current?.closest("[hidden]") &&
				!document.querySelector("dialog[open]")
			) {
				event.preventDefault();
				dialog.current?.showModal();
			}
		};
		window.addEventListener("keydown", shortcut);
		return () => window.removeEventListener("keydown", shortcut);
	}, []);

	function choose(item: Page) {
		dialog.current?.close();
		onOpen(item.id);
	}

	return (
		<>
			<button className={styles.trigger} onClick={() => dialog.current?.showModal()}>
				<MagnifyingGlass size={17} />
				Find page <kbd>⌘ / Ctrl K</kbd>
			</button>
			<dialog className={styles.finder} ref={dialog} onClose={() => setQuery("")} aria-label="Find a page">
				<form
					onSubmit={(event) => {
						event.preventDefault();
						if (!busy && results.length) choose(results[0]);
					}}
				>
					<input
						type="search"
						aria-label="Find page"
						placeholder="Type a title or path…"
						value={query}
						onChange={(event) => setQuery(event.target.value)}
					/>
					<button type="button" aria-label="Close search" onClick={() => dialog.current?.close()}>
						×
					</button>
				</form>
				{results.map((item) => (
					<button disabled={busy} key={item.id} onClick={() => choose(item)}>
						{title(item)}
						<small>{item.path}</small>
					</button>
				))}
				{!results.length && <p>No pages match</p>}
			</dialog>
		</>
	);
}
