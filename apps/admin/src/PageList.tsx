import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, Eye, MagnifyingGlass } from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Ago } from "./Ago";
import { Button } from "./Button";
import { request, status, title, type Page } from "./client";
import { arrange, pagesInScope, siteSections, statusCounts, type ListSearch } from "./listSearch";
import { refreshSite, stagesQuery } from "./queries";
import { StatusTag } from "./StatusTag";
import { ViewHeader } from "./ViewHeader";
import { useWorkspace } from "./workspaceContext";
import styles from "./PageList.module.css";

const PER_SCREEN = 50;
const TYPING_PAUSE = 150;

/** The site's pages. Its address holds every choice, so a list can be shared and Back returns to it. */
export function PageList() {
	const search = useSearch({ from: "/pages" });
	const { library, busy } = useWorkspace();
	const navigate = useNavigate();
	const [selected, setSelected] = useState<string[]>([]);

	const all = library?.pages ?? [];
	const scope = pagesInScope(all, search);
	const pages = arrange(scope, search);
	const lastScreen = Math.max(1, Math.ceil(pages.length / PER_SCREEN));
	const screen = Math.min(search.page ?? 1, lastScreen);
	const start = (screen - 1) * PER_SCREEN;
	const visible = pages.slice(start, start + PER_SCREEN);
	const chosen = visible.filter(({ id }) => selected.includes(id));

	const choices = JSON.stringify(search);
	useEffect(() => setSelected([]), [choices]);

	/** A new choice starts at the first screen. */
	function change(next: Partial<ListSearch>) {
		void navigate({ to: "/pages", search: { ...search, page: undefined, ...next }, replace: true });
	}

	const languages = library?.languages ?? [];
	const section = siteSections(all, search.language).find(({ folder }) => folder === search.folder);
	const heading = search.folder === undefined ? "All pages" : (section?.label ?? search.folder);

	return (
		<>
			<ViewHeader create title={heading} count={library && pages.length} />

			<div className={styles.filters}>
				<SearchBox key={search.folder} value={search.q ?? ""} onChange={(q) => change({ q: q || undefined })} />
				<div className={styles.statuses} role="group" aria-label="Status">
					<StatusChoice label="All" count={scope.length} chosen={!search.status} onChoose={() => change({ status: undefined })} />
					{statusCounts(scope, search.status).map(({ filter, count }) => (
						<StatusChoice
							key={filter}
							label={filter}
							count={count}
							chosen={search.status === filter}
							onChoose={() => change({ status: filter })}
						/>
					))}
				</div>
				{languages.length > 1 && (
					<select
						aria-label="Language"
						value={search.language ?? ""}
						onChange={(event) => change({ language: event.target.value || undefined })}
					>
						<option value="">All languages</option>
						{languages.map(({ code, name }) => (
							<option key={code} value={code}>
								{name}
							</option>
						))}
					</select>
				)}
			</div>

			<table className={styles.table}>
				<thead>
					<tr>
						<th className={styles.choose}>
							<label className={styles.check}>
								<input
									type="checkbox"
									aria-label="Select the pages on this screen"
									disabled={!visible.length}
									checked={visible.length > 0 && chosen.length === visible.length}
									onChange={(event) => setSelected(event.target.checked ? visible.map(({ id }) => id) : [])}
								/>
							</label>
						</th>
						<SortHeader label="Title" sort="title" search={search} onSort={change} />
						<SortHeader label="File" sort="path" search={search} onSort={change} className={styles.path} />
						<th className={styles.status}>Status</th>
						<th className={styles.editors}>Edited by</th>
						<SortHeader label="Updated" sort={undefined} search={search} onSort={change} className={styles.updated} />
					</tr>
				</thead>
				<tbody>
					{visible.map((page) => (
						<PageRow
							key={page.id}
							page={page}
							selected={selected.includes(page.id)}
							onSelect={(on) => setSelected(on ? [...selected, page.id] : selected.filter((id) => id !== page.id))}
						/>
					))}
				</tbody>
			</table>
			{!library && <p className={styles.empty}>Loading pages…</p>}
			{library && !pages.length && (
				<div className={styles.empty}>
					<p>{all.length ? "No page matches these filters." : "This site has no pages yet."}</p>
					{all.length > 0 && (
						<Button onClick={() => void navigate({ to: "/pages", search: {} })}>Show all pages</Button>
					)}
				</div>
			)}

			{chosen.length > 0 && <Selection pages={chosen} onDone={() => setSelected([])} />}
			{lastScreen > 1 && (
				<footer className={styles.footer}>
					<span>
						{start + 1}–{start + visible.length} of {pages.length}
					</span>
					<Button disabled={busy || screen === 1} onClick={() => change({ page: screen - 1 })}>
						Previous
					</Button>
					<Button disabled={busy || screen === lastScreen} onClick={() => change({ page: screen + 1 })}>
						Next
					</Button>
				</footer>
			)}
		</>
	);
}

/** Keeps its own text, because the address follows a moment later and must not move the caret. */
function SearchBox({ value, onChange }: { value: string; onChange(text: string): void }) {
	const [text, setText] = useState(value);
	const sent = useRef(value);
	const timer = useRef<number>(undefined);

	useEffect(() => {
		if (value === sent.current) return;
		sent.current = value;
		setText(value);
	}, [value]);
	useEffect(() => () => window.clearTimeout(timer.current), []);

	function type(next: string) {
		setText(next);
		window.clearTimeout(timer.current);
		timer.current = window.setTimeout(() => {
			sent.current = next;
			onChange(next);
		}, TYPING_PAUSE);
	}

	return (
		<label className={styles.search}>
			<MagnifyingGlass size={16} aria-hidden />
			<input
				type="search"
				className={styles.searchInput}
				aria-label="Search by title or path"
				placeholder="Search by title or path"
				value={text}
				onChange={(event) => type(event.target.value)}
			/>
		</label>
	);
}

interface ChoiceProps {
	label: string;
	count: number;
	chosen: boolean;
	onChoose(): void;
}

function StatusChoice({ label, count, chosen, onChoose }: ChoiceProps) {
	return (
		<button className={styles.choice} aria-pressed={chosen} onClick={onChoose}>
			{label} <span className={styles.count}>{count}</span>
		</button>
	);
}

interface SortHeaderProps {
	label: string;
	sort: ListSearch["sort"];
	search: ListSearch;
	className?: string;
	onSort(next: Partial<ListSearch>): void;
}

function SortHeader({ label, sort, search, className, onSort }: SortHeaderProps) {
	const active = search.sort === sort;
	const newestFirst = sort === undefined;
	const Arrow = newestFirst ? ArrowDown : ArrowUp;

	return (
		<th className={className} aria-sort={active ? (newestFirst ? "descending" : "ascending") : undefined}>
			<button className={styles.sort} onClick={() => onSort({ sort })}>
				{label}
				{active && <Arrow size={12} weight="bold" aria-hidden />}
			</button>
		</th>
	);
}

function PageRow({ page, selected, onSelect }: { page: Page; selected: boolean; onSelect(on: boolean): void }) {
	return (
		<tr className={styles.row} data-selected={selected || undefined}>
			<td className={styles.choose}>
				<label className={styles.check}>
					<input
						type="checkbox"
						aria-label={"Select " + title(page)}
						checked={selected}
						onChange={(event) => onSelect(event.target.checked)}
					/>
				</label>
			</td>
			<td className={styles.title}>
				<Link className={styles.link} to="/pages/$id" params={{ id: page.id }}>
					{title(page)}
				</Link>
			</td>
			<td className={styles.path}>{page.path.slice("content/".length)}</td>
			<td className={styles.status}>
				<StatusTag status={status(page)} />
			</td>
			<td className={styles.editors}>{page.editors?.join(", ")}</td>
			<td className={styles.updated}>{page.updated && <Ago date={page.updated} />}</td>
		</tr>
	);
}

/** What can be done to several pages at once. */
function Selection({ pages, onDone }: { pages: Page[]; onDone(): void }) {
	const client = useQueryClient();
	const navigate = useNavigate();
	const { busy, run } = useWorkspace();
	const { canStage = false } = useQuery(stagesQuery).data ?? {};
	const count = pages.length === 1 ? "1 page" : pages.length + " pages";

	function change(action: "publish" | "unpublish") {
		const question = action === "publish" ? `Publish ${count}?` : `Take ${count} off the site and keep the drafts?`;
		if (!confirm(question)) return;
		run(async () => {
			await request("bulk", "POST", { pages, action });
			await refreshSite(client);
			onDone();
			return "Updated " + count;
		});
	}

	return (
		<section className={styles.selection} aria-label="Selected pages">
			<span className={styles.selected}>{pages.length} selected</span>
			{canStage && (
				<Button onClick={() => void navigate({ to: "/staging", search: { pages: pages.map(({ id }) => id) } })}>
					<Eye size={16} />
					Stage selected
				</Button>
			)}
			<Button disabled={busy} onClick={() => change("publish")}>
				Publish selected
			</Button>
			<Button disabled={busy} onClick={() => change("unpublish")}>
				Unpublish selected
			</Button>
			<Button onClick={onDone}>Clear</Button>
		</section>
	);
}
