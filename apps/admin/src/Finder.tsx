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
import { ui } from "./interfaceText";
import styles from "./Finder.module.css";

const MAX_PAGES = 12;

const views = [
	{ label: ui.views.dashboard, to: "/", Icon: House },
	{ label: ui.views.allPages, to: "/pages", Icon: Files },
	{ label: ui.views.staging, to: "/staging", Icon: Eye },
	{ label: ui.views.publications, to: "/publications", Icon: PaperPlaneTilt },
	{ label: ui.views.media, to: "/media", Icon: Images },
	{ label: ui.views.team, to: "/team", Icon: Users },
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
			aria-label={ui.finder.label}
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
		{ key: "new", label: ui.shell.newPage, detail: ui.finder.action, Icon: Plus, open: startPage },
		...views.map(({ label, to, Icon }) => ({
			key: to,
			label,
			detail: ui.finder.view,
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
					aria-label={ui.finder.input}
					aria-expanded
					aria-controls={list}
					aria-activedescendant={results[active] && list + results[active].key}
					autoComplete="off"
					placeholder={ui.finder.placeholder}
					value={query}
					onKeyDown={move}
					onChange={(event) => {
						setQuery(event.target.value);
						setActive(0);
					}}
				/>
				<button className={styles.close} aria-label={ui.finder.close} onClick={close}>
					Esc
				</button>
			</div>
			<ul className={styles.results} id={list} role="listbox" aria-label={ui.finder.results}>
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
					{ui.finder.nothing(query)}
				</p>
			)}
		</>
	);
}
