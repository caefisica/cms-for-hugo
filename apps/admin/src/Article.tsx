import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useBlocker, useNavigate } from "@tanstack/react-router";
import { request, uploadFile, type Document } from "./client";
import { articleQuery, libraryQuery, publicationsQuery, stagesQuery } from "./queries";
import { Compare } from "./Compare";
import { GitReview } from "./GitReview";
import { Editor } from "./Editor";
import type { Action } from "./PublishBar";

export function Article({ initial }: { initial: Document }) {
	const client = useQueryClient();
	const navigate = useNavigate();
	const [page, setPage] = useState(initial);
	const [draft, setDraft] = useState(initial);
	const [revision, setRevision] = useState<Document>();
	const key = "draft:" + initial.id;
	const [message, setMessage] = useState("");
	const [busy, setBusy] = useState(false);

	const dirty = draft.source !== page.source || JSON.stringify(draft.resources) !== JSON.stringify(page.resources);
	async function run(task: () => Promise<void>) {
		setBusy(true);
		setMessage("");
		try {
			await task();
		} catch (cause) {
			setMessage(cause instanceof Error ? cause.message : "Request failed");
		} finally {
			setBusy(false);
		}
	}

	useBlocker({
		shouldBlockFn: () => {
			if (busy) return true;
			if (!dirty) return false;
			if (!confirm("Discard unsaved changes?")) return true;
			sessionStorage.removeItem(key);
			return false;
		},
		enableBeforeUnload: dirty,
	});

	useEffect(() => {
		const cached = sessionStorage.getItem(key);
		if (!cached) return;
		const recovered = JSON.parse(cached) as Document;
		if (
			confirm(
				recovered.draft === initial.draft
					? "Recover the changes from this tab?"
					: "Open this tab’s earlier work for review?",
			)
		) {
			setDraft({ ...initial, source: recovered.source, resources: recovered.resources });
			if (recovered.draft !== initial.draft)
				setMessage("Review the recovered text before saving over the latest draft.");
		} else sessionStorage.removeItem(key);
	}, [key, initial]);

	function load(doc: Document) {
		client.setQueryData(articleQuery(doc.id).queryKey, doc);
		const { source, resources, history, ...summary } = doc;
		client.setQueryData(libraryQuery.queryKey, (library) => {
			if (!library) return;
			const pages = library.pages.map((item) => (item.id === doc.id ? summary : item));
			pages.sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? "") || a.path.localeCompare(b.path));
			return { ...library, pages };
		});
		setPage(doc);
		setDraft(doc);
	}

	async function compare(id: string) {
		setRevision(await request<Document>("pages/" + page.id + "?revision=" + id));
	}

	/** A site connected to GitHub changes only when its build ends. */
	async function sentMessage(action: "publish" | "unpublish") {
		void client.invalidateQueries(stagesQuery);
		const { hasLiveStatus } = await client.fetchQuery(publicationsQuery);
		if (hasLiveStatus) return "Sent to the site. Publications shows when visitors can see the change.";
		return action === "publish"
			? "Published to the Hugo target. Site visibility depends on the next build and front matter."
			: "Unpublished";
	}

	async function deletePage() {
		if (!confirm("Delete this draft and its history? This cannot be undone.")) return;
		await request("pages/" + page.id, "DELETE", { draft: page.draft });
		sessionStorage.removeItem(key);
		client.setQueryData(libraryQuery.queryKey, (library) => {
			if (!library) return;
			return { ...library, pages: library.pages.filter(({ id }) => id !== page.id) };
		});
		await navigate({ to: "/", ignoreBlocker: true });
		client.removeQueries(articleQuery(page.id));
	}

	async function update(action: Action, autosave = false) {
		if (action === "delete") return deletePage();
		if (action === "unpublish" && !confirm("Remove the published page and keep the draft?")) return;
		const path = "pages/" + page.id;
		const token = { live: page.live, draft: page.draft };
		if (action === "save") {
			const attachments = draft.resources.map((file) => file.id);
			load(await request<Document>(path, "PUT", { ...token, source: draft.source, attachments, autosave }));
			sessionStorage.removeItem("draft:" + page.id);
			setMessage("Draft saved");
		} else {
			load(await request<Document>(path + "/" + action, "POST", token));
			setMessage(await sentMessage(action));
		}
	}

	useEffect(() => {
		if (!dirty || busy || revision || message) return;
		try {
			sessionStorage.setItem("draft:" + draft.id, JSON.stringify(draft));
		} catch {
			setMessage("Browser recovery unavailable. Save the draft manually.");
			return;
		}
		const timer = window.setTimeout(() => void run(() => update("save", true)), 5000);
		return () => window.clearTimeout(timer);
	}, [draft, dirty, busy, revision, message]);

	/** Attach the file and return its name, or nothing if the person keeps the file with that name. */
	async function upload(file: File) {
		const name = file.name.normalize("NFC");
		const taken = draft.siteFiles.includes(name) || draft.resources.some(({ filename }) => filename === name);
		if (taken && !confirm(`This page already has ${name}. Replace it?`)) return;

		setBusy(true);
		try {
			const resource = await uploadFile(file);
			setDraft((draft) => ({
				...draft,
				resources: [...draft.resources.filter(({ filename }) => filename !== resource.filename), resource],
			}));
			setMessage("");
			return resource.filename;
		} finally {
			setBusy(false);
		}
	}

	return (
		<div>
			{page.conflict && (
				<GitReview
					page={page}
					busy={busy || dirty}
					onResolve={(choice) =>
						run(async () => {
							const token = { draft: page.draft, live: page.live, choice };
							load(await request<Document>("pages/" + page.id + "/resolve", "POST", token));
							setMessage("Git changes reviewed");
						})
					}
				/>
			)}
			<Editor
				page={page}
				draft={draft}
				onBack={() => void navigate({ to: "/" })}
				message={message}
				busy={busy}
				dirty={dirty}
				onChange={(doc) => {
					setDraft(doc);
					setMessage("");
				}}
				onAction={(action) => run(() => update(action))}
				onRestore={(id) => run(() => compare(id))}
				onUpload={upload}
			/>
			{revision && draft && (
				<Compare
					current={draft}
					revision={revision}
					close={() => setRevision(undefined)}
					restore={() => {
						setDraft({ ...draft, source: revision.source, resources: revision.resources });
						setMessage("");
						setRevision(undefined);
					}}
				/>
			)}
		</div>
	);
}
