import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import {
	ArrowSquareOut,
	ArrowsClockwise,
	CaretUpDown,
	Eye,
	Files,
	Folder,
	House,
	Images,
	Key,
	List,
	MagnifyingGlass,
	PaperPlaneTilt,
	SignOut,
	Users,
} from "@phosphor-icons/react";
import { useState } from "react";
import { Brand } from "./Brand";
import { LanguageChoice } from "./LanguageChoice";
import { Menu, MenuItem } from "./Menu";
import type { Page } from "./client";
import { siteSections, topFolder } from "./listSearch";
import { profileQuery, publicationsQuery, stagesQuery } from "./queries";
import { ThemeChoice } from "./ThemeChoice";
import { useWorkspace } from "./workspaceContext";
import { ui } from "./interfaceText";
import styles from "./Sidebar.module.css";

interface Props {
	/** The page in the editor, to which a phone gives its whole height. */
	openPage?: Page;
	/** The language that the list shows, which the counts follow. */
	language?: string;
	onImport(): void;
	onBackup(): void;
	onSignOut(): void;
}

export function Sidebar({ openPage, language, onImport, onBackup, onSignOut }: Props) {
	const editing = !!openPage;
	const openFolder = openPage && topFolder(openPage);
	const { library, busy, openFinder } = useWorkspace();
	const { stages = [] } = useQuery(stagesQuery).data ?? {};
	const { publications = [] } = useQuery(publicationsQuery).data ?? {};
	const profile = useQuery(profileQuery).data;
	const [expanded, setExpanded] = useState(false);

	const sections = siteSections(library?.pages ?? [], language);
	const total = sections.reduce((sum, { pages }) => sum + pages, 0);
	const ready = stages.filter(({ status, outdated, published }) => status === "ready" && !outdated && !published);
	const building = publications.some(({ status }) => status === "building");

	return (
		<aside className={styles.sidebar} data-editing={editing || undefined}>
			<header className={styles.header}>
				<Brand />
				<button className={styles.phoneButton} aria-label={ui.sidebar.search} onClick={openFinder}>
					<MagnifyingGlass size={20} />
				</button>
				<button className={styles.phoneButton} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
					<List size={20} />
					{ui.sidebar.menu}
				</button>
			</header>

			<button className={styles.search} onClick={openFinder}>
				<MagnifyingGlass size={16} />
				{ui.sidebar.search}
				<kbd className={styles.key}>Ctrl K</kbd>
			</button>

			<nav
				className={styles.nav}
				data-open={expanded}
				aria-label={ui.sidebar.workspace}
				onClick={({ target }) => {
					if (target instanceof Element && target.closest("a")) setExpanded(false);
				}}
			>
				<Link className={styles.item} to="/" activeOptions={{ exact: true }}>
					<House size={17} />
					<span className={styles.label}>{ui.views.dashboard}</span>
				</Link>
				<Link className={styles.item} to="/staging" activeOptions={{ includeSearch: false }}>
					<Eye size={17} />
					<span className={styles.label}>{ui.views.staging}</span>
					{ready.length > 0 && <span className={styles.notice}>{ui.sidebar.ready(ready.length)}</span>}
				</Link>
				<Link className={styles.item} to="/publications">
					<PaperPlaneTilt size={17} />
					<span className={styles.label}>{ui.views.publications}</span>
					{building && <span className={styles.notice}>{ui.sidebar.building}</span>}
				</Link>
				<Link className={styles.item} to="/media">
					<Images size={17} />
					<span className={styles.label}>{ui.views.media}</span>
				</Link>
				<Link className={styles.item} to="/team">
					<Users size={17} />
					<span className={styles.label}>{ui.views.team}</span>
				</Link>

				<h2 className={styles.group}>{ui.sidebar.pages}</h2>
				<Link
					className={styles.item}
					to="/pages"
					search={{ folder: undefined, language }}
					activeOptions={{ explicitUndefined: true, exact: editing }}
				>
					<Files size={17} />
					<span className={styles.label}>{ui.views.allPages}</span>
					{library && <span className={styles.count}>{total}</span>}
				</Link>
				{sections.map(({ folder, label, pages }) => (
					<Link
						key={folder}
						className={styles.item}
						to="/pages"
						search={{ folder, language }}
						aria-current={folder === openFolder || undefined}
					>
						<Folder size={17} />
						<span className={styles.label}>{label}</span>
						<span className={styles.count}>{pages}</span>
					</Link>
				))}
			</nav>

			<footer className={styles.footer} data-open={expanded}>
				{library?.siteUrl && (
					<a className={styles.item} href={library.siteUrl} target="_blank" rel="noreferrer">
						<ArrowSquareOut size={17} />
						<span className={styles.label}>{ui.sidebar.viewSite}</span>
					</a>
				)}
				<Menu
					className={styles.account}
					aria-label={ui.sidebar.accountOf(profile?.name)}
					trigger={
						<>
							<span className={styles.avatar} aria-hidden>
								{profile?.github ? (
									<img src={`https://avatars.githubusercontent.com/u/${profile.github}?s=48`} alt="" />
								) : (
									(profile?.name ?? "?").charAt(0).toUpperCase()
								)}
							</span>
							<span className={styles.label}>{profile?.name ?? ui.sidebar.account}</span>
							<CaretUpDown size={14} />
						</>
					}
				>
					<div className={styles.choices}>
						<LanguageChoice />
						<ThemeChoice />
					</div>
					{library?.canImport && (
						<MenuItem disabled={busy} onClick={onImport}>
							<ArrowsClockwise size={17} />
							{ui.sidebar.sync}
						</MenuItem>
					)}
					<MenuItem disabled={busy} onClick={onBackup}>
						<Key size={17} />
						{ui.sidebar.addPasskey}
					</MenuItem>
					<MenuItem disabled={busy} onClick={onSignOut}>
						<SignOut size={17} />
						{ui.sidebar.signOut}
					</MenuItem>
				</Menu>
			</footer>
		</aside>
	);
}
