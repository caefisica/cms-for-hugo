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
import { Menu, MenuItem } from "./Menu";
import type { Page } from "./client";
import { siteSections, topFolder } from "./listSearch";
import { profileQuery, publicationsQuery, stagesQuery } from "./queries";
import { ThemeChoice } from "./ThemeChoice";
import { useWorkspace } from "./workspaceContext";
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
				<button className={styles.phoneButton} aria-label="Search" onClick={openFinder}>
					<MagnifyingGlass size={20} />
				</button>
				<button className={styles.phoneButton} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
					<List size={20} />
					Menu
				</button>
			</header>

			<button className={styles.search} onClick={openFinder}>
				<MagnifyingGlass size={16} />
				Search
				<kbd className={styles.key}>Ctrl K</kbd>
			</button>

			<nav
				className={styles.nav}
				data-open={expanded}
				aria-label="Workspace"
				onClick={({ target }) => {
					if (target instanceof Element && target.closest("a")) setExpanded(false);
				}}
			>
				<Link className={styles.item} to="/" activeOptions={{ exact: true }}>
					<House size={17} />
					<span className={styles.label}>Dashboard</span>
				</Link>
				<Link className={styles.item} to="/staging" activeOptions={{ includeSearch: false }}>
					<Eye size={17} />
					<span className={styles.label}>Staging</span>
					{ready.length > 0 && <span className={styles.notice}>{ready.length} ready</span>}
				</Link>
				<Link className={styles.item} to="/publications">
					<PaperPlaneTilt size={17} />
					<span className={styles.label}>Publications</span>
					{building && <span className={styles.notice}>Building</span>}
				</Link>
				<Link className={styles.item} to="/media">
					<Images size={17} />
					<span className={styles.label}>Media</span>
				</Link>
				<Link className={styles.item} to="/team">
					<Users size={17} />
					<span className={styles.label}>Team</span>
				</Link>

				<h2 className={styles.group}>Pages</h2>
				<Link
					className={styles.item}
					to="/pages"
					search={{ folder: undefined, language }}
					activeOptions={{ explicitUndefined: true, exact: editing }}
				>
					<Files size={17} />
					<span className={styles.label}>All pages</span>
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
						<span className={styles.label}>View site</span>
					</a>
				)}
				<Menu
					className={styles.account}
					aria-label={"Account: " + (profile?.name ?? "you")}
					trigger={
						<>
							<span className={styles.avatar} aria-hidden>
								{profile?.github ? (
									<img src={`https://avatars.githubusercontent.com/u/${profile.github}?s=48`} alt="" />
								) : (
									(profile?.name ?? "?").charAt(0).toUpperCase()
								)}
							</span>
							<span className={styles.label}>{profile?.name ?? "Account"}</span>
							<CaretUpDown size={14} />
						</>
					}
				>
					<ThemeChoice />
					{library?.canImport && (
						<MenuItem disabled={busy} onClick={onImport}>
							<ArrowsClockwise size={17} />
							Import from Hugo
						</MenuItem>
					)}
					<MenuItem disabled={busy} onClick={onBackup}>
						<Key size={17} />
						Add passkey
					</MenuItem>
					<MenuItem disabled={busy} onClick={onSignOut}>
						<SignOut size={17} />
						Sign out
					</MenuItem>
				</Menu>
			</footer>
		</aside>
	);
}
