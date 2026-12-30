import { useNavigate } from "@tanstack/react-router";
import {
	Eye,
	FileText,
	Files,
	House,
	Images,
	MagnifyingGlass,
	PaperPlaneTilt,
	Plus,
	Users,
	type Icon,
} from "@phosphor-icons/react";
import { useEffect, useId, useState, type KeyboardEvent, type RefObject } from "react";
import { title, type Page } from "./client";
import { matchesText, plain } from "./listSearch";
import { useWorkspace } from "./workspaceContext";
import styles from "./Finder.module.css";

const MAX_PAGES = 12;

const views = [
	{ label: "Dashboard", to: "/", Icon: House },
	{ label: "All pages", to: "/pages", Icon: Files },
	{ label: "Staging", to: "/staging", Icon: Eye },
	{ label: "Publications", to: "/publications", Icon: PaperPlaneTilt },
	{ label: "Media", to: "/media", Icon: Images },
	{ label: "Team", to: "/team", Icon: Users },
] as const;

interface Result {
	key: string;
	label: string;
	detail: string;
	Icon: Icon;
	open(): void;
}

/** Opens any page or view from the keyboard. */
export function Finder({ dialog }: { dialog: RefObject<HTMLDialogElement | null> }) {
	const [closed, setClosed] = useState(0);

	useEffect(() => {
		function shortcut(event: globalThis.KeyboardEvent) {
			if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "k") return;
			if (document.querySelector("dialog[open]")) return;
			event.preventDefault();
			dialog.current?.showModal();
		}
		window.addEventListener("keydown", shortcut);
		return () => window.removeEventListener("keydown", shortcut);
	}, [dialog]);

	return (
		<dialog
			className={styles.finder}
			ref={dialog}
			aria-label="Find a page or view"
			onClose={() => setClosed(closed + 1)}
			onClick={({ target, currentTarget }) => target === currentTarget && currentTarget.close()}
		>
			<Search key={closed} close={() => dialog.current?.close()} />
		</dialog>
	);
}

function Search({ close }: { close(): void }) {
	const { library, busy, startPage } = useWorkspace();
	const navigate = useNavigate();
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const list = useId();

	const wanted = plain(query.trim());
	const actions: Result[] = [
		{ key: "new", label: "New page", detail: "Action", Icon: Plus, open: startPage },
		...views.map(({ label, to, Icon }) => ({
			key: to,
			label,
			detail: "View",
			Icon,
			open: () => void navigate({ to }),
		})),
	];
	const inTitle = (page: Page) => plain(title(page)).includes(wanted);
	const pages = (library?.pages ?? [])
		.filter((page) => matchesText(page, wanted))
		.sort((a, b) => Number(inTitle(b)) - Number(inTitle(a)))
		.slice(0, MAX_PAGES);
	const results: Result[] = [
		...actions.filter(({ label }) => plain(label).includes(wanted)),
		...pages.map((page) => ({
			key: page.id,
			label: title(page),
			detail: page.path.slice("content/".length),
			Icon: FileText,
			open: () => void navigate({ to: "/pages/$id", params: { id: page.id } }),
		})),
	];

	function choose(result?: Result) {
		if (!result || busy) return;
		close();
		result.open();
	}

	function move(event: KeyboardEvent) {
		const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
		if (event.key === "Enter") choose(results[active]);
		else if (step && results.length) setActive((active + step + results.length) % results.length);
		else return;
		event.preventDefault();
	}

	return (
		<>
			<div className={styles.field}>
				<MagnifyingGlass size={18} aria-hidden />
				<input
					className={styles.input}
					role="combobox"
					aria-label="Find page"
					aria-expanded
					aria-controls={list}
					aria-activedescendant={results[active] && list + results[active].key}
					autoComplete="off"
					placeholder="Go to a page or view…"
					value={query}
					onKeyDown={move}
					onChange={(event) => {
						setQuery(event.target.value);
						setActive(0);
					}}
				/>
				<button className={styles.close} aria-label="Close search" onClick={close}>
					Esc
				</button>
			</div>
			<ul className={styles.results} id={list} role="listbox" aria-label="Results">
				{results.map((result, index) => (
					<li
						key={result.key}
						id={list + result.key}
						role="option"
						className={styles.result}
						aria-selected={index === active}
						ref={index === active ? (element) => element?.scrollIntoView({ block: "nearest" }) : undefined}
						onMouseMove={() => setActive(index)}
						onClick={() => choose(result)}
					>
						<result.Icon size={17} aria-hidden />
						<span className={styles.label}>{result.label}</span>
						<small className={styles.detail}>{result.detail}</small>
					</li>
				))}
			</ul>
			{!results.length && (
				<p className={styles.empty} role="status">
					Nothing matches “{query}”.
				</p>
			)}
		</>
	);
}
