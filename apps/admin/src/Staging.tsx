import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "./Button";
import { request, status, title, type Page, type Stage } from "./client";
import { libraryQuery, refreshSite, stagesQuery } from "./queries";
import styles from "./Staging.module.css";

const MAX_PAGES = 20;

function countPages(count: number) {
	return count === 1 ? "1 page" : count + " pages";
}

/** A stage starts from the site's newest version, so both callers sync first. */
function startStage(pages: Page[]) {
	return request("stages", "POST", { pages: pages.map(({ id, draft }) => ({ id, draft })) });
}

function canBeStaged(page: Page) {
	return page.draft !== page.live && !page.conflict;
}

/** Builds a private copy of the whole site with the drafts that belong together, then publishes exactly those. */
export function Staging({ pages }: { pages: Page[] }) {
	const client = useQueryClient();
	const staging = useQuery(stagesQuery);
	const [selected, setSelected] = useState<string[]>([]);
	const [notice, setNotice] = useState("");
	const [error, setError] = useState("");
	/** The stage whose button was pressed, or "new". */
	const [working, setWorking] = useState<string>();

	const drafts = pages.filter(canBeStaged);
	const chosen = drafts.filter((page) => selected.includes(page.id));
	const { stages = [], canStage } = staging.data ?? {};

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
			setError(cause instanceof Error ? cause.message : "Request failed");
		} finally {
			setWorking(undefined);
		}
	}

	async function stageChosen() {
		if (!chosen.length || chosen.length > MAX_PAGES) throw new Error(`Choose 1 to ${MAX_PAGES} pages.`);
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
		if (conflict) throw new Error("Open " + title(conflict) + " and review its Git changes first.");
		const changed = current.filter(canBeStaged);
		if (!changed.length) throw new Error("These pages have no unpublished changes left.");

		await startStage(changed);
		await client.invalidateQueries(stagesQuery);
		return "";
	}

	async function publish({ id, pages }: Stage) {
		if (!confirm(`Publish ${countPages(pages.length)} to the site, exactly as staged?`)) return "";
		await request("stages/" + id + "/publish", "POST").finally(() => refreshSite(client));
		return "Sent to the site. Publications shows when visitors can see the change.";
	}

	async function copyLink({ id }: Stage) {
		const link = await request<{ url: string; expires: number }>("stages/" + id + "/link", "POST");
		await navigator.clipboard.writeText(link.url);
		const until = new Date(link.expires).toLocaleDateString();
		return `Link copied. Anyone who has it can see this version until ${until}.`;
	}

	if (staging.data && !canStage) return <p>Staging needs a site connected to GitHub.</p>;

	return (
		<section className={styles.staging}>
			<h2 className={styles.heading}>Unpublished pages</h2>
			<p>Choose the pages that belong together. They are added to a private copy of the whole site.</p>
			{drafts.length ? (
				<ul className={styles.drafts}>
					{drafts.map((page) => (
						<li key={page.id}>
							<label className={styles.draft}>
								<input
									type="checkbox"
									checked={selected.includes(page.id)}
									onChange={(event) => toggle(page.id, event.target.checked)}
								/>
								<span className={styles.name}>
									{title(page)}
									<small className={styles.detail}>{page.path.slice(8)}</small>
									{page.hidden && (
										<small className={styles.detail}>
											Marked as a draft in its settings, so Hugo leaves it out of the site.
										</small>
									)}
								</span>
								<span>{status(page)}</span>
							</label>
						</li>
					))}
				</ul>
			) : (
				<p>Every page is published. Save a draft to stage it.</p>
			)}
			{drafts.length > 0 && (
				<Button primary className={styles.action} aria-busy={working === "new"} onClick={() => run("new", stageChosen)}>
					{working === "new" ? "Starting…" : chosen.length ? "Stage " + countPages(chosen.length) : "Stage pages"}
				</Button>
			)}
			<p role="alert">{error || staging.error?.message}</p>
			<p role="status">{notice}</p>

			{stages.length > 0 && <h2 className={styles.heading}>Staged versions</h2>}
			{stages.map((item) => (
				<StagedVersion
					key={item.id}
					stage={item}
					pages={pages}
					working={working === item.id}
					onCopy={() => run(item.id, () => copyLink(item))}
					onPublish={() => run(item.id, () => publish(item))}
					onStageAgain={() => run(item.id, () => stageAgain(item))}
				/>
			))}
		</section>
	);
}

const STATUS = {
	queued: "Waiting to build",
	building: "Building",
	ready: "Ready",
	failed: "Failed",
};

interface VersionProps {
	stage: Stage;
	pages: Page[];
	working: boolean;
	onCopy(): void;
	onPublish(): void;
	onStageAgain(): void;
}

function StagedVersion({ stage, pages, working, onCopy, onPublish, onStageAgain }: VersionProps) {
	const time = new Date(stage.created).toLocaleString();
	const ready = stage.status === "ready";
	const names = stage.pages.map(({ id, path }) => {
		const page = pages.find((candidate) => candidate.id === id);
		return page ? title(page) : path;
	});

	return (
		<article className={styles.version} aria-label={"Staged " + time} aria-busy={working}>
			<header className={styles.summary}>
				<strong role="status">{stage.published ? "Published" : STATUS[stage.status]}</strong>
				<time>{time}</time>
			</header>
			<p>{names.join(", ")}</p>
			{(stage.status === "queued" || stage.status === "building") && <p>This usually takes a few minutes.</p>}
			{ready && stage.outdated && !stage.published && (
				<p>The site or one of these drafts has changed since, so this version can no longer be published.</p>
			)}
			{stage.error && (
				<details>
					<summary className={styles.reason}>Why it failed</summary>
					<pre className={styles.output}>{stage.error}</pre>
				</details>
			)}
			<div className={styles.actions}>
				{ready && (
					<a
						className={styles.open}
						href={"/admin/api/stages/" + stage.id + "/open"}
						target="_blank"
						rel="noreferrer"
						aria-label={"Open the version staged " + time}
					>
						Open
					</a>
				)}
				{ready && !stage.outdated && !stage.published && (
					<Button className={styles.action} aria-label={"Publish the version staged " + time} onClick={onPublish}>
						Publish
					</Button>
				)}
				{!stage.published && (stage.status === "failed" || (ready && stage.outdated)) && (
					<Button className={styles.action} aria-label={"Stage again the pages of " + time} onClick={onStageAgain}>
						Stage again
					</Button>
				)}
				{ready && (
					<Button className={styles.action} aria-label={"Copy a link to the version staged " + time} onClick={onCopy}>
						Copy link
					</Button>
				)}
			</div>
		</article>
	);
}
