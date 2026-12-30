import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, Eye, MagnifyingGlass } from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Ago } from "./Ago";
import { Button } from "./Button";
import { request, status, title, type Page } from "./client";
import { arrange, pagesInScope, siteSections, statusCounts, type ListSearch } from "./listSearch";
import { PublishDialog } from "./PublishDialog";
import { refreshSite, stagesQuery } from "./queries";
import { StatusTag } from "./StatusTag";
import { ViewHeader } from "./ViewHeader";
import { useWorkspace } from "./workspaceContext";
import { ui } from "./interfaceText";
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
	const heading = search.folder === undefined ? ui.views.allPages : (section?.label ?? search.folder);

	return (
		<>
			<ViewHeader create title={heading} count={library && pages.length} />

			<div className={styles.filters}>
				<SearchBox key={search.folder} value={search.q ?? ""} onChange={(q) => change({ q: q || undefined })} />
				<div className={styles.statuses} role="group" aria-label={ui.list.status}>
					<StatusChoice
						label={ui.list.all}
						count={scope.length}
						chosen={!search.status}
						onChoose={() => change({ status: undefined })}
					/>
					{statusCounts(scope, search.status).map(({ filter, count }) => (
						<StatusChoice
							key={filter}
							label={ui.status[filter]}
							count={count}
							chosen={search.status === filter}
							onChoose={() => change({ status: filter })}
						/>
					))}
				</div>
				{languages.length > 1 && (
					<select
						aria-label={ui.list.language}
						value={search.language ?? ""}
						onChange={(event) => change({ language: event.target.value || undefined })}
					>
						<option value="">{ui.list.allLanguages}</option>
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
									aria-label={ui.list.selectScreen}
									disabled={!visible.length}
									checked={visible.length > 0 && chosen.length === visible.length}
									onChange={(event) => setSelected(event.target.checked ? visible.map(({ id }) => id) : [])}
								/>
							</label>
						</th>
						<SortHeader label={ui.list.title} sort="title" search={search} onSort={change} />
						<SortHeader label={ui.list.file} sort="path" search={search} onSort={change} className={styles.path} />
						<th className={styles.status}>{ui.list.status}</th>
						<th className={styles.editors}>{ui.list.editedBy}</th>
						<SortHeader
							label={ui.list.updated}
							sort={undefined}
							search={search}
							onSort={change}
							className={styles.updated}
						/>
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
			{!library && <p className={styles.empty}>{ui.loadingPages}</p>}
			{library && !pages.length && (
				<div className={styles.empty}>
					<p>{all.length ? ui.list.noMatch : ui.noPages}</p>
					{all.length > 0 && (
						<Button onClick={() => void navigate({ to: "/pages", search: {} })}>{ui.list.showAll}</Button>
					)}
				</div>
			)}

			{chosen.length > 0 && <Selection pages={chosen} onDone={() => setSelected([])} />}
			{lastScreen > 1 && (
				<footer className={styles.footer}>
					<span>{ui.list.range(start + 1, start + visible.length, pages.length)}</span>
					<Button disabled={busy || screen === 1} onClick={() => change({ page: screen - 1 })}>
						{ui.list.previous}
					</Button>
					<Button disabled={busy || screen === lastScreen} onClick={() => change({ page: screen + 1 })}>
						{ui.list.next}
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
				aria-label={ui.list.search}
				placeholder={ui.list.search}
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
						aria-label={ui.list.select(title(page))}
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
	const count = pages.length;

	const [publishing, setPublishing] = useState(false);

	function change(action: "publish" | "unpublish", note?: string) {
		run(async () => {
			await request("bulk", "POST", { pages, action, note });
			await refreshSite(client);
			onDone();
			return ui.list.done(count);
		});
	}

	return (
		<section className={styles.selection} aria-label={ui.list.selection}>
			<span className={styles.selected}>{ui.list.selected(count)}</span>
			{canStage && (
				<Button onClick={() => void navigate({ to: "/staging", search: { pages: pages.map(({ id }) => id) } })}>
					<Eye size={16} />
					{ui.list.stage}
				</Button>
			)}
			<Button disabled={busy} onClick={() => setPublishing(true)}>
				{ui.list.publish}
			</Button>
			<Button disabled={busy} onClick={() => confirm(ui.list.confirmUnpublish(count)) && change("unpublish")}>
				{ui.list.unpublish}
			</Button>
			<Button onClick={onDone}>{ui.list.clear}</Button>
			{publishing && (
				<PublishDialog
					pages={pages.map((page) => ({ id: page.id, name: title(page) }))}
					onPublish={(note) => change("publish", note)}
					onClose={() => setPublishing(false)}
				/>
			)}
		</section>
	);
}
