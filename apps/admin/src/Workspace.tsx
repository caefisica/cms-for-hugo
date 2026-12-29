import { Compare } from "./Compare";
import { lazy, Suspense, useEffect, useRef, useState } from "react";

import { request, type Document, type Library, type Resource } from "./client";

import { PageBrowser } from "./PageBrowser";

import { NewPage } from "./NewPage";
import type { Action } from "./PublishBar";

const Editor = lazy(() => import("./Editor").then(({ Editor }) => ({ default: Editor })));

export function Workspace({ onBackup, onSignOut }: { onBackup(): Promise<void>; onSignOut(): Promise<void> }) {
	const [revision, setRevision] = useState<Document>();
	const [library, setLibrary] = useState<Library>();
	const [page, setPage] = useState<Document>();
	const [draft, setDraft] = useState<Document>();
	const [message, setMessage] = useState("");
	const [busy, setBusy] = useState(false);
	const dialog = useRef<HTMLDialogElement>(null);
	const dirty = draft?.source !== page?.source || JSON.stringify(draft?.resources) !== JSON.stringify(page?.resources);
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

	function load(doc: Document) {
		history.replaceState(null, "", "#page/" + doc.id);
		setPage(doc);
		setDraft(doc);
	}

	async function refresh(scan = false) {
		if (scan) {
			const result = await request<{ count: number }>("import", "POST");
			setMessage(result.count + " Markdown files found");
		}
		const result = await request<Library>("pages");
		setLibrary(result);
	}

	useEffect(() => {
		void run(async () => {
			await refresh();
			const id = location.hash.match(/^#page\/([\w-]+)$/)?.[1];
			if (id) await open(id);
		});
	}, []);
	useEffect(() => {
		if (!dirty) return;
		const warn = (event: BeforeUnloadEvent) => event.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [dirty]);

	async function open(id: string, revision?: string) {
		const doc = await request<Document>("pages/" + id + (revision ? "?revision=" + revision : ""));
		if (revision) {
			setRevision(doc);
			return;
		}
		load(doc);
		const key = "draft:" + doc.id;
		const cached = sessionStorage.getItem(key);
		if (cached) {
			const recovered = JSON.parse(cached) as Document;
			if (recovered.draft === doc.draft && confirm("Recover the changes from this tab?"))
				setDraft({ ...doc, source: recovered.source, resources: recovered.resources });
			else sessionStorage.removeItem(key);
		}
	}

	async function create(form: FormData) {
		const path = "content/" + String(form.get("path")).trim();
		const source = "---\ntitle: " + JSON.stringify(form.get("title")) + "\n---\n\n";
		load(await request<Document>("pages", "POST", { path, source }));

		setLibrary(await request<Library>("pages"));
		dialog.current?.close();
	}

	async function update(action: Action) {
		if (!page || !draft) return;
		if (action === "unpublish" && !confirm("Remove the published page and keep the draft?")) return;
		const path = "pages/" + page.id;
		const token = { live: page.live, draft: page.draft };
		if (action === "save") {
			const attachments = draft.resources.map((file) => file.id);
			load(await request<Document>(path, "PUT", { ...token, source: draft.source, attachments }));
			sessionStorage.removeItem("draft:" + page.id);
			setMessage("Draft saved");
		} else {
			load(await request<Document>(path + "/" + action, "POST", token));
			setMessage(
				action === "publish"
					? "Published to the Hugo target. Site visibility depends on the next build and front matter."
					: "Unpublished",
			);
		}
		await refresh();
	}

	useEffect(() => {
		if (!dirty || !draft || busy || revision || message) return;
		try {
			sessionStorage.setItem("draft:" + draft.id, JSON.stringify(draft));
		} catch {
			setMessage("Browser recovery unavailable. Save the draft manually.");
			return;
		}
		const timer = window.setTimeout(() => void run(() => update("save")), 5000);
		return () => window.clearTimeout(timer);
	}, [draft, dirty, busy, revision, message]);

	async function upload(file: File) {
		if (!draft) return;
		const form = new FormData();
		form.set("file", file);
		const resource = await request<Resource>("resources", "POST", form);
		setDraft({ ...draft, resources: [...draft.resources.filter((item) => item.filename !== file.name), resource] });
	}

	return (
		<main aria-busy={busy}>
			<div hidden={!!page}>
				<PageBrowser
					message={message}
					onBackup={() =>
						run(async () => {
							await onBackup();
							setMessage("Passkey added");
						})
					}
					onSignOut={() => run(onSignOut)}
					library={library}

					busy={busy}

					onOpen={(id) => run(() => open(id))}
					onCreate={() => {
						setMessage("");
						dialog.current?.showModal();
					}}
					onBulk={(pages, action) =>
						run(async () => {
							await request("bulk", "POST", { pages, action });
							await refresh();
							setMessage("Updated " + pages.length + " pages");
						})
					}
					onImport={() => run(() => refresh(true))}
				/>
			</div>
			{page && draft && (
				<Suspense fallback={<p>Opening editor…</p>}>
					<Editor
						page={{ ...page, ...library?.pages.find((item) => item.id === page.id) }}
						draft={draft}
						onBack={() => {
							if (dirty && !confirm("Discard unsaved changes?")) return;
							sessionStorage.removeItem("draft:" + page.id);
							history.replaceState(null, "", location.pathname);
							setPage(undefined);
							setDraft(undefined);
							setMessage("");
						}}
						message={message}
						busy={busy}
						dirty={dirty}
						onChange={(doc) => {
							setDraft(doc);
							setMessage("");
						}}
						onAction={(action) => run(() => update(action))}
						onRestore={(id) => page && run(() => open(page.id, id))}
						onUpload={(file) => run(() => upload(file))}
					/>
				</Suspense>
			)}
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
			<NewPage dialog={dialog} message={message} busy={busy} onCreate={(form) => run(() => create(form))} />
		</main>
	);
}
