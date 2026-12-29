import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { request, status, type Document, type Library, type Resource } from "./client";
import "./main.css";

function Workspace() {
	const [library, setLibrary] = useState<Library>();
	const [page, setPage] = useState<Document>();
	const [draft, setDraft] = useState<Document>();
	const [query, setQuery] = useState("");
	const [filter, setFilter] = useState("");
	const [message, setMessage] = useState("");
	const [busy, setBusy] = useState(false);
	const dialog = useRef<HTMLDialogElement>(null);
	const dirty = draft?.source !== page?.source || JSON.stringify(draft?.resources) !== JSON.stringify(page?.resources);
	const pages = library?.pages.filter((item) => item.path.toLowerCase().includes(query.toLowerCase()) &&
		(!filter || status(item) === filter)) ?? [];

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
		if (!page && result.pages.length) load(await request<Document>("pages/" + result.pages[0].id));
	}

	useEffect(() => { void run(refresh); }, []);
	useEffect(() => {
		if (!dirty) return;
		const warn = (event: BeforeUnloadEvent) => event.preventDefault();
		window.addEventListener("beforeunload", warn);
		return () => window.removeEventListener("beforeunload", warn);
	}, [dirty]);

	async function open(id: string, revision?: string) {
		if (dirty && !confirm("Discard unsaved changes?")) return;
		const doc = await request<Document>("pages/" + id + (revision ? "?revision=" + revision : ""));
		if (revision) setDraft(doc);
		else load(doc);
	}

	async function create(form: FormData) {
		const path = "content/" + String(form.get("path")).trim();
		const source = "---\ntitle: " + JSON.stringify(form.get("title")) + "\n---\n\n";
		load(await request<Document>("pages", "POST", { path, source }));
		setQuery("");
		setFilter("");
		setLibrary(await request<Library>("pages"));
		dialog.current?.close();
	}

	async function update(action: "save" | "publish" | "unpublish") {
		if (!page || !draft) return;
		if (action === "unpublish" && !confirm("Remove the published page and keep the draft?")) return;
		const path = "pages/" + page.id;
		const token = { live: page.live, draft: page.draft };
		if (action === "save") {
			const attachments = draft.resources.map((file) => file.id);
			load(await request<Document>(path, "PUT", { ...token, source: draft.source, attachments }));
			setMessage("Draft saved");
		} else {
			load(await request<Document>(path + "/" + action, "POST", token));
			setMessage(action === "publish" ? "Published" : "Unpublished");
		}
		await refresh();
	}

	async function upload(file: File) {
		if (!draft) return;
		const form = new FormData();
		form.set("file", file);
		const resource = await request<Resource>("resources", "POST", form);
		setDraft({ ...draft, resources: [...draft.resources.filter((item) => item.filename !== file.name), resource] });
	}

	return <main aria-busy={busy}>
		<aside>
			<header><b><span className="logo">H</span> CMS for Hugo</b></header>
			<section className="tools">
				<button className="primary" disabled={busy || dirty} onClick={() => { setMessage(""); dialog.current?.showModal(); }}>＋ New page</button>
				<input type="search" aria-label="Search paths" placeholder="Search paths" value={query} onChange={(event) => setQuery(event.target.value)} />
				<select aria-label="Status" value={filter} onChange={(event) => setFilter(event.target.value)}>
					<option value="">All pages ({library?.pages.length ?? 0})</option>
					{["Published", "Draft", "Changes"].map((label) => <option key={label}>{label}</option>)}
				</select>
			</section>
			<nav aria-label="Pages">
				{pages.map((item) => <button key={item.id} disabled={busy} aria-current={page?.id === item.id}
					onClick={() => run(() => open(item.id))}><span>{item.path.slice(8)}</span><small>{status(item)}</small></button>)}
				{library && !pages.length && <p>{library.pages.length ? "No matching pages" : "No pages yet"}</p>}
			</nav>
			{library?.canImport && <footer><button disabled={busy || dirty} onClick={() => run(() => refresh(true))}>Import from Hugo</button></footer>}
		</aside>
		<article>
			<p role="status">{busy ? "Working…" : message}</p>
			{page && draft ? <>
				<header><h1>{page.path}</h1><small>{dirty ? "Unsaved" : status(page)}</small></header>
				<section className="actions">
					<select aria-label="Revision history" disabled={busy} value="" onChange={(event) => {
						const id = event.target.value;
						if (id) void run(() => open(page.id, id));
					}}>
						<option value="">History ({page.history.length})</option>
						{page.history.map((version) => <option key={version.id} value={version.id}>
							{new Date(version.created).toLocaleString()}{version.id === page.live ? " · Published" : ""}
						</option>)}
					</select>
					{page.live && <button disabled={busy || dirty} onClick={() => run(() => update("unpublish"))}>Unpublish</button>}
					<button className={dirty ? "primary" : ""} disabled={!dirty || busy} onClick={() => run(() => update("save"))}>Save draft</button>
					<button className={dirty ? "" : "primary"} disabled={busy || dirty || page.live === page.draft}
						onClick={() => run(() => update("publish"))}>Publish</button>
				</section>
				<textarea key={page.id} readOnly={busy} value={draft.source} aria-label="Markdown source" spellCheck={false}
					onChange={(event) => {
						const text = event.target.value;
						setDraft({ ...draft, source: page.source.includes("\r\n") ? text.replaceAll("\n", "\r\n") : text });
						setMessage("");
					}} />
				{/\/_?index\.md$/.test(page.path) && <footer>
					<label>Bundle resources <input type="file" disabled={busy} onChange={(event) => {
						const file = event.target.files?.[0];
						if (file) void run(() => upload(file));
						event.target.value = "";
					}} /></label>
					{draft.resources.map((file) => <button key={file.id} disabled={busy} aria-label={"Detach " + file.filename}
						onClick={() => setDraft({ ...draft, resources: draft.resources.filter((item) => item.id !== file.id) })}>{file.filename} ×</button>)}
				</footer>}
			</> : library && <section className="empty"><h1>Start with a Hugo page</h1>
				<p>{library.canImport ? "Import your content directory or create a new page." : "Create a new page to start writing."}</p></section>}
		</article>
		<dialog ref={dialog}>
			<form onSubmit={(event) => {
				event.preventDefault();
				const form = new FormData(event.currentTarget);
				void run(() => create(form));
			}}>
				<h1>New page</h1>
				<label>Title<input name="title" required /></label>
				<label>Path inside content/<input name="path" placeholder="blog/my-page/index.md" required pattern=".+[.]md" /></label>
				<p role="alert">{message}</p>
				<button type="button" onClick={() => dialog.current?.close()}>Cancel</button>
				<button className="primary" disabled={busy}>Create draft</button>
			</form>
		</dialog>
	</main>;
}

createRoot(document.getElementById("admin-root")!).render(<Workspace />);
