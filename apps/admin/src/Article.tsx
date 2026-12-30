import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useBlocker, useNavigate } from "@tanstack/react-router";
import { request, uploadFile, type Document } from "./client";
import { articleQuery, libraryQuery, publicationsQuery, stagesQuery } from "./queries";
import { Compare } from "./Compare";
import { GitReview } from "./GitReview";
import { Editor, type Action, type Notice } from "./Editor";
import { useWorkspace } from "./workspaceContext";

const AUTOSAVE_AFTER = 5000;

export function Article({ initial }: { initial: Document }) {
	const client = useQueryClient();
	const navigate = useNavigate();
	const { lastList } = useWorkspace();
	const [page, setPage] = useState(initial);
	const [draft, setDraft] = useState(initial);
	const [revision, setRevision] = useState<Document>();
	const [notice, setNotice] = useState<Notice>();
	const [busy, setBusy] = useState(false);

	const key = "draft:" + initial.id;
	const path = "pages/" + page.id;
	const dirty = draft.source !== page.source || JSON.stringify(draft.resources) !== JSON.stringify(page.resources);

	async function run(task: () => Promise<Notice | void>) {
		setBusy(true);
		setNotice(undefined);
		try {
			setNotice((await task()) ?? undefined);
		} catch (cause) {
			setNotice({ kind: "error", text: cause instanceof Error ? cause.message : "Request failed" });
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
				setNotice({ kind: "info", text: "Review the recovered text before saving over the latest draft." });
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
		setRevision(await request<Document>(path + "?revision=" + id));
	}

	async function save(autosave: boolean) {
		const attachments = draft.resources.map((file) => file.id);
		const token = { live: page.live, draft: page.draft };
		const saved = await request<Document>(path, "PUT", { ...token, source: draft.source, attachments, autosave });
		load(saved);
		sessionStorage.removeItem(key);
		return saved;
	}

	async function saveDraft(autosave: boolean): Promise<Notice> {
		await save(autosave);
		return { kind: "saved", text: "Draft saved" };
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

	/** Publishes what is on the screen, so unsaved work is saved first. */
	async function send(action: "publish" | "unpublish"): Promise<Notice> {
		const { live, draft: saved } = action === "publish" && dirty ? await save(false) : page;
		load(await request<Document>(path + "/" + action, "POST", { live, draft: saved }));
		return { kind: "info", text: await sentMessage(action) };
	}

	async function deletePage() {
		await request(path, "DELETE", { draft: page.draft });
		sessionStorage.removeItem(key);
		client.setQueryData(libraryQuery.queryKey, (library) => {
			if (!library) return;
			return { ...library, pages: library.pages.filter(({ id }) => id !== page.id) };
		});
		await navigate({ to: "/pages", search: lastList, ignoreBlocker: true });
		client.removeQueries(articleQuery(page.id));
	}

	function act(action: Action) {
		if (action === "save") void run(() => saveDraft(false));
		if (action === "publish") void run(() => send("publish"));
		if (action === "unpublish" && confirm("Remove the published page and keep the draft?"))
			void run(() => send("unpublish"));
		if (action === "delete" && confirm("Delete this draft and its history? This cannot be undone."))
			void run(deletePage);
	}

	// A notice asks for a look first, so nothing is saved behind it.
	useEffect(() => {
		if (!dirty || busy || revision || notice) return;
		try {
			sessionStorage.setItem(key, JSON.stringify(draft));
		} catch {
			setNotice({ kind: "error", text: "Browser recovery unavailable. Save the draft manually." });
			return;
		}
		const timer = window.setTimeout(() => void run(() => saveDraft(true)), AUTOSAVE_AFTER);
		return () => window.clearTimeout(timer);
	}, [draft, dirty, busy, revision, notice]);

	useEffect(() => {
		function shortcut(event: KeyboardEvent) {
			if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") return;
			event.preventDefault();
			if (dirty && !busy && !document.querySelector("dialog[open]")) act("save");
		}
		window.addEventListener("keydown", shortcut);
		return () => window.removeEventListener("keydown", shortcut);
	});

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
			setNotice(undefined);
			return resource.filename;
		} finally {
			setBusy(false);
		}
	}

	return (
		<>
			{page.conflict && (
				<GitReview
					page={page}
					busy={busy || dirty}
					onResolve={(choice) =>
						run(async () => {
							const token = { draft: page.draft, live: page.live, choice };
							load(await request<Document>(path + "/resolve", "POST", token));
							return { kind: "info", text: "Git changes reviewed" };
						})
					}
				/>
			)}
			<Editor
				page={page}
				draft={draft}
				notice={notice}
				busy={busy}
				dirty={dirty}
				onChange={(doc) => {
					setDraft(doc);
					setNotice(undefined);
				}}
				onAction={act}
				onCompare={(id) => void run(() => compare(id))}
				onUpload={upload}
			/>
			{revision && (
				<Compare
					current={draft}
					revision={revision}
					close={() => setRevision(undefined)}
					restore={() => {
						setDraft({ ...draft, source: revision.source, resources: revision.resources });
						setNotice(undefined);
						setRevision(undefined);
					}}
				/>
			)}
		</>
	);
}
