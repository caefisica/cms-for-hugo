import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "./Button";
import { request, status, title, type Page, type Stage } from "./client";
import { stagesQuery } from "./queries";
import styles from "./Staging.module.css";

const MAX_PAGES = 20;

function message(cause: unknown) {
	return cause instanceof Error ? cause.message : "Request failed";
}

function stageLabel(count: number) {
	if (!count) return "Stage pages";
	return count === 1 ? "Stage 1 page" : `Stage ${count} pages`;
}

/** Builds a private copy of the whole site with the drafts that belong together. */
export function Staging({ pages }: { pages: Page[] }) {
	const client = useQueryClient();
	const staging = useQuery(stagesQuery);
	const [selected, setSelected] = useState<string[]>([]);
	const [notice, setNotice] = useState("");
	const [error, setError] = useState("");
	const [sending, setSending] = useState(false);

	const drafts = pages.filter((page) => page.draft !== page.live && !page.conflict);
	const chosen = drafts.filter((page) => selected.includes(page.id));
	const { stages = [], canStage } = staging.data ?? {};

	function toggle(id: string, checked: boolean) {
		setSelected(checked ? [...selected, id] : selected.filter((other) => other !== id));
	}

	async function stage() {
		if (sending) return;
		setError("");
		setNotice("");
		if (!chosen.length || chosen.length > MAX_PAGES) return setError(`Choose 1 to ${MAX_PAGES} pages.`);

		setSending(true);
		try {
			await request("stages", "POST", { pages: chosen.map(({ id, draft }) => ({ id, draft })) });
			setSelected([]);
			await client.invalidateQueries(stagesQuery);
		} catch (cause) {
			setError(message(cause));
		} finally {
			setSending(false);
		}
	}

	async function copyLink(id: string) {
		setError("");
		setNotice("");
		try {
			const link = await request<{ url: string; expires: number }>("stages/" + id + "/link", "POST");
			await navigator.clipboard.writeText(link.url);
			setNotice(
				"Link copied. Anyone who has it can see this version until " +
					new Date(link.expires).toLocaleDateString() +
					".",
			);
		} catch (cause) {
			setError(message(cause));
		}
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
				<Button primary className={styles.action} aria-busy={sending} onClick={stage}>
					{sending ? "Starting…" : stageLabel(chosen.length)}
				</Button>
			)}
			<p role="alert">{error || staging.error?.message}</p>
			<p role="status">{notice}</p>

			{stages.length > 0 && <h2 className={styles.heading}>Staged versions</h2>}
			{stages.map((item) => (
				<StagedVersion key={item.id} stage={item} pages={pages} onCopy={() => copyLink(item.id)} />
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

function StagedVersion({ stage, pages, onCopy }: { stage: Stage; pages: Page[]; onCopy(): void }) {
	const time = new Date(stage.created).toLocaleString();
	const names = stage.pages.map(({ id, path }) => {
		const page = pages.find((candidate) => candidate.id === id);
		return page ? title(page) : path;
	});

	return (
		<article className={styles.version} aria-label={"Staged " + time}>
			<header className={styles.summary}>
				<strong role="status">{STATUS[stage.status]}</strong>
				<time>{time}</time>
			</header>
			<p>{names.join(", ")}</p>
			{(stage.status === "queued" || stage.status === "building") && <p>This usually takes a few minutes.</p>}
			{stage.status === "ready" && stage.outdated && (
				<p>The site or one of these drafts has changed since. Stage the pages again to see the latest version.</p>
			)}
			{stage.error && (
				<details>
					<summary className={styles.reason}>Why it failed</summary>
					<pre className={styles.output}>{stage.error}</pre>
				</details>
			)}
			{stage.status === "ready" && (
				<div className={styles.actions}>
					<a
						className={styles.open}
						href={"/admin/api/stages/" + stage.id + "/open"}
						target="_blank"
						rel="noreferrer"
						aria-label={"Open the version staged " + time}
					>
						Open
					</a>
					<Button className={styles.action} aria-label={"Copy a link to the version staged " + time} onClick={onCopy}>
						Copy link
					</Button>
				</div>
			)}
		</article>
	);
}
