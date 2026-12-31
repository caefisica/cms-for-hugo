import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearch } from "@tanstack/react-router";
import { Ago, fullTime } from "./Ago";
import { Button } from "./Button";
import { UnpublishedChanges } from "./Changes";
import { ChangesDialog } from "./ChangesDialog";
import { isUnpublished, request, status, title, type Page, type Stage } from "./client";
import { pageNames } from "./publicationText";
import { PublishDialog } from "./PublishDialog";
import { libraryQuery, refreshSite, stagesQuery } from "./queries";
import { BuildTag, StatusTag } from "./StatusTag";
import { ViewHeader } from "./ViewHeader";
import { useWorkspace } from "./workspaceContext";
import { ui } from "./interfaceText";
import styles from "./Staging.module.css";

const MAX_PAGES = 20;

/** A stage starts from the site's newest version, so both callers sync first. */
function startStage(pages: Page[]) {
	return request("stages", "POST", { pages: pages.map(({ id, draft }) => ({ id, draft })) });
}

/** Builds a private copy of the whole site with the drafts that belong together, then publishes exactly those. */
export function Staging() {
	const client = useQueryClient();
	const { library } = useWorkspace();
	const staging = useQuery(stagesQuery);
	const arrived = useSearch({ from: "/staging" }).pages ?? [];
	const [selected, setSelected] = useState(arrived);
	const [notice, setNotice] = useState("");
	const [error, setError] = useState("");
	/** The stage whose button was pressed, or "new". */
	const [working, setWorking] = useState<string>();
	const [publishing, setPublishing] = useState<Stage>();
	const [reviewing, setReviewing] = useState<Page>();

	const pages = library?.pages ?? [];
	const drafts = pages.filter(isUnpublished);
	const chosen = drafts.filter((page) => selected.includes(page.id));
	const { stages = [], canStage } = staging.data ?? {};

	/** A version that can still be published holds each page's newest draft. */
	function staged(stage: Stage) {
		return pages.filter((page) => stage.pages.some(({ id }) => id === page.id));
	}

	function toggle(id: string, checked: boolean) {
		setSelected(checked ? [...selected, id] : selected.filter((other) => other !== id));
	}

	async function run(name: string, task: () => Promise<string>) {
		if (working) return;
		setWorking(name);
		setError("");
		setNotice("");
		try {
			setNotice(await task());
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : ui.requestFailed);
		} finally {
			setWorking(undefined);
		}
	}

	async function stageChosen() {
		if (!chosen.length || chosen.length > MAX_PAGES) throw new Error(ui.staging.chooseUpTo(MAX_PAGES));
		try {
			await request("import", "POST");
			await startStage(chosen);
		} finally {
			await refreshSite(client);
		}
		setSelected([]);
		return "";
	}

	async function stageAgain(stage: Stage) {
		await request("import", "POST");
		await refreshSite(client);
		const library = await client.ensureQueryData(libraryQuery);
		const current = library.pages.filter((page) => stage.pages.some(({ id }) => id === page.id));

		const conflict = current.find((page) => page.conflict);
		if (conflict) throw new Error(ui.staging.reviewFirst(title(conflict)));
		const changed = current.filter(isUnpublished);
		if (!changed.length) throw new Error(ui.staging.nothingLeft);

		await startStage(changed);
		await client.invalidateQueries(stagesQuery);
		return "";
	}

	async function publish({ id }: Stage, note: string) {
		await request("stages/" + id + "/publish", "POST", { note }).finally(() => refreshSite(client));
		return ui.sent;
	}

	async function copyLink({ id }: Stage) {
		const link = await request<{ url: string; expires: number }>("stages/" + id + "/link", "POST");
		await navigator.clipboard.writeText(link.url);
		return ui.staging.linkCopied(fullTime(link.expires));
	}

	if (staging.data && !canStage) {
		return (
			<>
				<ViewHeader title={ui.views.staging} />
				<p className={styles.staging}>{ui.staging.needsGitHub}</p>
			</>
		);
	}

	return (
		<>
			<ViewHeader title={ui.views.staging} />
			<section className={styles.staging}>
				<h2 className={styles.heading}>{ui.staging.drafts}</h2>
				<p className={styles.hint}>{ui.staging.help}</p>
				{!library && <p>{ui.loadingPages}</p>}
				{library && !drafts.length && <p>{ui.staging.empty}</p>}
				{drafts.length > 0 && (
					<>
						<ul className={styles.drafts}>
							{drafts.map((page) => (
								<li key={page.id} className={styles.row}>
									<label className={styles.draft}>
										<input
											type="checkbox"
											checked={selected.includes(page.id)}
											onChange={(event) => toggle(page.id, event.target.checked)}
										/>
										<span className={styles.name}>
											{title(page)}
											<small className={styles.detail}>{page.path.slice("content/".length)}</small>
											{page.hidden && <small className={styles.detail}>{ui.staging.hidden}</small>}
										</span>
										{!page.live && <StatusTag status={status(page)} />}
									</label>
									{page.live && (
										<Button aria-label={ui.changes.see(title(page))} onClick={() => setReviewing(page)}>
											{ui.changes.show}
										</Button>
									)}
								</li>
							))}
						</ul>
						<Button primary aria-busy={working === "new"} onClick={() => run("new", stageChosen)}>
							{working === "new"
								? ui.staging.starting
								: chosen.length
									? ui.staging.stageCount(chosen.length)
									: ui.staging.stage}
						</Button>
					</>
				)}
				<p role="alert">{error || staging.error?.message}</p>
				<p role="status">{notice}</p>

				{stages.length > 0 && <h2 className={styles.heading}>{ui.staging.versions}</h2>}
				{stages.map((item) => (
					<StagedVersion
						key={item.id}
						stage={item}
						pages={pages}
						working={working === item.id}
						onCopy={() => run(item.id, () => copyLink(item))}
						onPublish={() => setPublishing(item)}
						onStageAgain={() => run(item.id, () => stageAgain(item))}
					/>
				))}
			</section>
			{reviewing && (
				<ChangesDialog heading={title(reviewing)} onClose={() => setReviewing(undefined)}>
					<UnpublishedChanges page={reviewing} />
				</ChangesDialog>
			)}
			{publishing && (
				<PublishDialog
					pages={staged(publishing).map((page) => ({ ...page, name: title(page) }))}
					detail={ui.staging.exactly}
					onPublish={(note) => void run(publishing.id, () => publish(publishing, note))}
					onClose={() => setPublishing(undefined)}
				/>
			)}
		</>
	);
}

const TAGS = {
	queued: "building",
	building: "building",
	ready: "good",
	failed: "failed",
	outdated: "outdated",
	published: "good",
} as const;

interface VersionProps {
	stage: Stage;
	pages: Page[];
	working: boolean;
	onCopy(): void;
	onPublish(): void;
	onStageAgain(): void;
}

function StagedVersion({ stage, pages, working, onCopy, onPublish, onStageAgain }: VersionProps) {
	const time = fullTime(stage.created);
	const ready = stage.status === "ready";
	const current = ready && !stage.outdated && !stage.published;
	const stale = ready && stage.outdated && !stage.published;
	const shown = stage.published ? "published" : stale ? "outdated" : stage.status;

	return (
		<article className={styles.version} aria-label={ui.staging.version(time)} aria-busy={working}>
			<header className={styles.summary}>
				<span role="status">
					<BuildTag state={TAGS[shown]}>{ui.staging.status[shown]}</BuildTag>
				</span>
				<Ago date={stage.created} />
			</header>
			<p className={styles.name}>{pageNames(stage.pages, pages)}</p>
			{(stage.status === "queued" || stage.status === "building") && <p className={styles.hint}>{ui.staging.wait}</p>}
			{stale && <p className={styles.hint}>{ui.staging.stale}</p>}
			{stage.error && (
				<details>
					<summary className={styles.reason}>{ui.staging.whyFailed}</summary>
					<pre className={styles.output}>{stage.error}</pre>
				</details>
			)}
			<div className={styles.actions}>
				{ready && (
					<a
						className={styles.open}
						data-current={current || undefined}
						href={"/admin/api/stages/" + stage.id + "/open"}
						target="_blank"
						rel="noreferrer"
						aria-label={ui.staging.openVersion(time)}
					>
						{ui.staging.open}
					</a>
				)}
				{current && (
					<Button aria-label={ui.staging.publishVersion(time)} onClick={onPublish}>
						{ui.staging.publish}
					</Button>
				)}
				{(stale || (stage.status === "failed" && !stage.published)) && (
					<Button aria-label={ui.staging.stageAgain(time)} onClick={onStageAgain}>
						{ui.staging.again}
					</Button>
				)}
				{ready && (
					<Button aria-label={ui.staging.copyVersionLink(time)} onClick={onCopy}>
						{ui.staging.copyLink}
					</Button>
				)}
			</div>
		</article>
	);
}
