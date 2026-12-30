import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Ago } from "./Ago";
import { isUnpublished, status, title, type Page, type Publication, type Stage } from "./client";
import { publicationName, publicationState } from "./publicationText";
import { publicationsQuery, stagesQuery } from "./queries";
import { BuildTag, StatusTag } from "./StatusTag";
import { ViewHeader } from "./ViewHeader";
import { useWorkspace } from "./workspaceContext";
import styles from "./Dashboard.module.css";

const ROWS = 8;
const PUBLICATIONS = 5;

/** What waits for someone, then what reached the site. */
export function Dashboard() {
	const { library } = useWorkspace();
	const { stages = [] } = useQuery(stagesQuery).data ?? {};
	const { publications = [], hasLiveStatus = false } = useQuery(publicationsQuery).data ?? {};

	return (
		<>
			<ViewHeader create title="Dashboard" />
			{library ? (
				<div className={styles.dashboard}>
					<Attention pages={library.pages} stages={stages} publications={publications} />
					<Unpublished pages={library.pages} />
					{hasLiveStatus && (
						<LatestPublications pages={library.pages} publications={publications.slice(0, PUBLICATIONS)} />
					)}
				</div>
			) : (
				<p className={styles.loading}>Loading pages…</p>
			)}
		</>
	);
}

function Panel({ heading, more, children }: { heading: string; more?: ReactNode; children: ReactNode }) {
	return (
		<section className={styles.panel} aria-label={heading}>
			<header className={styles.heading}>
				<h2 className={styles.name}>{heading}</h2>
				{more}
			</header>
			{children}
		</section>
	);
}

interface AttentionProps {
	pages: Page[];
	stages: Stage[];
	publications: Publication[];
}

/** Shown only when something is wrong or waits for a decision. */
function Attention({ pages, stages, publications }: AttentionProps) {
	const problems = pages.filter((page) => page.conflict || page.invalid);
	const ready = stages.filter((stage) => stage.status === "ready" && !stage.outdated && !stage.published);
	const last = publications[0];
	const unfinished = last && (last.status === "failed" || last.status === "building") ? last : undefined;
	if (!problems.length && !ready.length && !unfinished) return null;

	return (
		<Panel heading="Needs attention">
			<ul className={styles.rows}>
				{unfinished && (
					<li className={styles.row}>
						<Link className={styles.link} to="/publications">
							{publicationName(unfinished, pages)}
						</Link>
						<BuildTag state={unfinished.status === "failed" ? "failed" : "building"}>
							{unfinished.status === "failed" ? "Publishing failed" : "Building the site"}
						</BuildTag>
						<span className={styles.when}>
							<Ago date={unfinished.created} />
						</span>
					</li>
				)}
				{ready.map((stage) => (
					<li key={stage.id} className={styles.row}>
						<Link className={styles.link} to="/staging">
							Staged version of {stage.pages.length === 1 ? "1 page" : stage.pages.length + " pages"}
						</Link>
						<BuildTag state="good">Ready to check</BuildTag>
						<span className={styles.when}>
							<Ago date={stage.created} />
						</span>
					</li>
				))}
				{problems.slice(0, ROWS).map((page) => (
					<PageRow key={page.id} page={page} />
				))}
			</ul>
		</Panel>
	);
}

function PageRow({ page }: { page: Page }) {
	return (
		<li className={styles.row}>
			<Link className={styles.link} to="/pages/$id" params={{ id: page.id }}>
				{title(page)}
			</Link>
			<StatusTag status={status(page)} />
			<span className={styles.when}>
				{!!page.editors?.length && <span className={styles.who}>{page.editors.join(", ")}</span>}
				{page.updated && <Ago date={page.updated} />}
			</span>
		</li>
	);
}

function Unpublished({ pages }: { pages: Page[] }) {
	const drafts = pages.filter(isUnpublished);

	return (
		<Panel
			heading="Unpublished work"
			more={
				drafts.length > 0 && (
					<Link className={styles.more} to="/pages" search={{ status: "Unpublished" }}>
						See all {drafts.length}
					</Link>
				)
			}
		>
			{drafts.length ? (
				<ul className={styles.rows}>
					{drafts.slice(0, ROWS).map((page) => (
						<PageRow key={page.id} page={page} />
					))}
				</ul>
			) : (
				<p className={styles.empty}>
					{pages.length ? "Every page is published. Open one to change it." : "This site has no pages yet."}
				</p>
			)}
		</Panel>
	);
}

function LatestPublications({ pages, publications }: { pages: Page[]; publications: Publication[] }) {
	return (
		<Panel
			heading="Latest publications"
			more={
				publications.length > 0 && (
					<Link className={styles.more} to="/publications">
						See all
					</Link>
				)
			}
		>
			{publications.length ? (
				<ul className={styles.rows}>
					{publications.map((publication) => {
						const { id, authors, created } = publication;
						const { state, label } = publicationState(publication);
						return (
							<li key={id} className={styles.row}>
								<Link className={styles.link} to="/publications">
									{publicationName(publication, pages)}
								</Link>
								<BuildTag state={state}>{label}</BuildTag>
								<span className={styles.when}>
									{authors.length > 0 && <span className={styles.who}>{authors.join(", ")}</span>}
									<Ago date={created} />
								</span>
							</li>
						);
					})}
				</ul>
			) : (
				<p className={styles.empty}>Nothing has been published from here yet.</p>
			)}
		</Panel>
	);
}
