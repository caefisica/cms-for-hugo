import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useBlocker, useNavigate } from "@tanstack/react-router";
import { request, title, uploadFile, type Document } from "./client";
import { articleQuery, libraryQuery, publicationsQuery, revisionQuery, stagesQuery } from "./queries";
import { Button } from "./Button";
import { Changes, UnpublishedChanges } from "./Changes";
import { ChangesDialog } from "./ChangesDialog";
import { GitReview } from "./GitReview";
import { ui } from "./interfaceText";
import { Editor, type Action, type Notice } from "./Editor";
import { PublishDialog } from "./PublishDialog";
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
	const [autosaving, setAutosaving] = useState(false);
	const [publishing, setPublishing] = useState(false);
	const [reviewing, setReviewing] = useState(false);

	const latest = useRef(draft);
	useLayoutEffect(() => {
		latest.current = draft;
	});

	const key = "draft:" + initial.id;
	const path = "pages/" + page.id;
	const dirty = draft.source !== page.source || JSON.stringify(draft.resources) !== JSON.stringify(page.resources);

	async function run(task: () => Promise<Notice | void>) {
		setBusy(true);
		setNotice(undefined);
		try {
			setNotice((await task()) ?? undefined);
		} catch (cause) {
			setNotice({ kind: "error", text: cause instanceof Error ? cause.message : ui.requestFailed });
		} finally {
			setBusy(false);
		}
	}

	useBlocker({
		shouldBlockFn: () => {
			if (busy || autosaving) return true;
			if (!dirty) return false;
			if (!confirm(ui.editor.confirmDiscard)) return true;
			sessionStorage.removeItem(key);
			return false;
		},
		enableBeforeUnload: dirty,
	});

	useEffect(() => {
		const cached = sessionStorage.getItem(key);
		if (!cached) return;
		const recovered = JSON.parse(cached) as Document;
		if (confirm(recovered.draft === initial.draft ? ui.editor.confirmRecover : ui.editor.confirmReview)) {
			setDraft({ ...initial, source: recovered.source, resources: recovered.resources });
			if (recovered.draft !== initial.draft) setNotice({ kind: "info", text: ui.editor.reviewRecovered });
		} else sessionStorage.removeItem(key);
	}, [key, initial]);

	function load(doc: Document, sent?: Document) {
		client.setQueryData(articleQuery(doc.id).queryKey, doc);
		const { source, resources, history, ...summary } = doc;
		client.setQueryData(libraryQuery.queryKey, (library) => {
			if (!library) return;
			const pages = library.pages.map((item) => (item.id === doc.id ? summary : item));
			pages.sort((a, b) => (b.updated ?? "").localeCompare(a.updated ?? "") || a.path.localeCompare(b.path));
			return { ...library, pages };
		});
		setPage(doc);
		setDraft(({ source, resources }) => {
			const typedSince = sent && (source !== sent.source || resources !== sent.resources);
			return typedSince ? { ...doc, source, resources } : doc;
		});
	}

	async function compare(id: string) {
		setRevision(await client.ensureQueryData(revisionQuery(page.id, id)));
	}

	function restore() {
		if (!revision) return;
		setDraft({ ...draft, source: revision.source, resources: revision.resources });
		setNotice(undefined);
		setRevision(undefined);
	}

	/** An autosave keeps what the person types while it runs. */
	async function save(autosave: boolean) {
		const attachments = draft.resources.map((file) => file.id);
		const token = { live: page.live, draft: page.draft };
		const saved = await request<Document>(path, "PUT", { ...token, source: draft.source, attachments, autosave });
		load(saved, autosave ? draft : undefined);
		sessionStorage.removeItem(key);
		return saved;
	}

	async function saveDraft(): Promise<Notice> {
		await save(false);
		return { kind: "saved", text: ui.editor.saved };
	}

	/** Leaves the text open for writing, so it reports only a failure or a draft that is still the saved one. */
	async function autosave() {
		setAutosaving(true);
		try {
			await save(true);
			if (latest.current === draft) setNotice({ kind: "saved", text: ui.editor.saved });
		} catch (cause) {
			setNotice({ kind: "error", text: cause instanceof Error ? cause.message : ui.requestFailed });
		} finally {
			setAutosaving(false);
		}
	}

	/** A site connected to GitHub changes only when its build ends. */
	async function sentMessage(action: "publish" | "unpublish") {
		void client.invalidateQueries(stagesQuery);
		const { hasLiveStatus } = await client.fetchQuery(publicationsQuery);
		if (hasLiveStatus) return ui.sent;
		return action === "publish" ? ui.editor.publishedLocally : ui.editor.unpublished;
	}

	/** People publish what is on the screen, so unsaved work is saved first. */
	async function askToPublish() {
		if (dirty) await save(false);
		setPublishing(true);
	}

	async function send(action: "publish" | "unpublish", note?: string): Promise<Notice> {
		const { live, draft: saved } = page;
		load(await request<Document>(path + "/" + action, "POST", { live, draft: saved, note }));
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
		if (action === "save") void run(saveDraft);
		if (action === "publish") void run(askToPublish);
		if (action === "unpublish" && confirm(ui.editor.confirmUnpublish)) void run(() => send("unpublish"));
		if (action === "delete" && confirm(ui.editor.confirmDelete)) void run(deletePage);
	}

	// A notice asks for a look first, so nothing is saved behind it.
	useEffect(() => {
		if (!dirty || busy || revision || notice) return;
		try {
			sessionStorage.setItem(key, JSON.stringify(draft));
		} catch {
			setNotice({ kind: "error", text: ui.editor.noRecovery });
			return;
		}
		if (autosaving) return;
		const timer = window.setTimeout(() => void autosave(), AUTOSAVE_AFTER);
		return () => window.clearTimeout(timer);
	}, [draft, dirty, busy, autosaving, revision, notice]);

	useEffect(() => {
		function shortcut(event: KeyboardEvent) {
			if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "s") return;
			event.preventDefault();
			if (dirty && !busy && !autosaving && !document.querySelector("dialog[open]")) act("save");
		}
		window.addEventListener("keydown", shortcut);
		return () => window.removeEventListener("keydown", shortcut);
	});

	/** Attach the file and return its name, or nothing if the person keeps the file with that name. */
	async function upload(file: File) {
		const name = file.name.normalize("NFC");
		const taken = draft.siteFiles.includes(name) || draft.resources.some(({ filename }) => filename === name);
		if (taken && !confirm(ui.editor.confirmReplace(name))) return;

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
					busy={busy || autosaving || dirty}
					onResolve={(choice) =>
						run(async () => {
							const token = { draft: page.draft, live: page.live, choice };
							load(await request<Document>(path + "/resolve", "POST", token));
							return { kind: "info", text: ui.editor.reviewed };
						})
					}
				/>
			)}
			<Editor
				page={page}
				draft={draft}
				notice={notice}
				busy={busy}
				autosaving={autosaving}
				dirty={dirty}
				onChange={(doc) => {
					setDraft(doc);
					setNotice(undefined);
				}}
				onAction={act}
				onCompare={(id) => void run(() => compare(id))}
				onChanges={() => setReviewing(true)}
				onUpload={upload}
			/>
			{reviewing && (
				<ChangesDialog heading={ui.changes.unpublished} onClose={() => setReviewing(false)}>
					<UnpublishedChanges page={page} after={draft} />
				</ChangesDialog>
			)}
			{publishing && (
				<PublishDialog
					pages={[{ ...page, name: title(page) }]}
					onPublish={(note) => void run(() => send("publish", note))}
					onClose={() => setPublishing(false)}
				/>
			)}
			{revision && (
				<ChangesDialog
					heading={ui.history.compare}
					onClose={() => setRevision(undefined)}
					action={
						<Button primary onClick={restore}>
							{ui.history.restore}
						</Button>
					}
				>
					<Changes before={draft} after={revision} />
				</ChangesDialog>
			)}
		</>
	);
}
