import { markdown } from "@codemirror/lang-markdown";
import { EditorView } from "@codemirror/view";
import { ArrowLeft, DotsThree, EyeSlash, SlidersHorizontal, Trash } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import CodeMirror from "@uiw/react-codemirror";
import { useMemo, useRef, useState, useTransition } from "react";
import { Button } from "./Button";
import { status, type Document, type Resource } from "./client";
import { frontMatter } from "./frontMatter";
import { siteSections, topFolder } from "./listSearch";
import { Media } from "./Media";
import { Menu, MenuItem } from "./Menu";
import { PageFields } from "./PageFields";
import { PageSettings } from "./PageSettings";
import { SharingCard } from "./SharingCard";
import { PageView } from "./PageView";
import { textFields, useSitePage } from "./sitePageQuery";
import { modelsQuery } from "./queries";
import { Segments } from "./Segments";
import { placeBlock } from "./shortcodeForm";
import { StatusTag } from "./StatusTag";
import { useDark } from "./theme";
import { useWorkspace } from "./workspaceContext";
import { WritingCanvas, type CanvasHandle } from "./WritingCanvas";
import { ui } from "./interfaceText";
import styles from "./Editor.module.css";

const extensions = [
	markdown(),
	EditorView.lineWrapping,
	EditorView.contentAttributes.of({ "aria-label": ui.editor.sourceLabel }),
];

export type Action = "save" | "publish" | "unpublish" | "delete";
const modes = ["page", "write", "source"] as const;
type Mode = (typeof modes)[number];

/** Each person keeps the view that they chose last. */
function lastMode(): Mode {
	return modes.find((mode) => mode === localStorage.getItem("editor-view")) ?? "page";
}

/** The latest result. A saved draft is a quiet word in the bar, and the rest takes a line of its own. */
export interface Notice {
	kind: "saved" | "info" | "error";
	text: string;
}

interface Props {
	/** The page as it was last saved. */
	page: Document;
	draft: Document;
	notice?: Notice;
	/** Nothing can change, neither the text nor the page. */
	busy: boolean;
	/** The text can change, but a second save or a publication has to wait. */
	autosaving: boolean;
	dirty: boolean;
	onChange(doc: Document): void;
	onAction(action: Action): void;
	onCompare(revision: string): void;
	/** Show what the draft changes on the site. */
	onChanges(): void;
	/** Attach a file and return its name, or nothing if the person cancels. */
	onUpload(file: File): Promise<string | undefined>;
}

export function Editor({
	page,
	draft,
	notice,
	busy,
	autosaving,
	dirty,
	onChange,
	onAction,
	onCompare,
	onChanges,
	onUpload,
}: Props) {
	const [pending, transition] = useTransition();
	const [chosenMode, setMode] = useState(lastMode);
	const [media, setMedia] = useState(false);
	const [settings, setSettings] = useState(() => window.matchMedia("(min-width: 1100px)").matches);
	const [writing, setWriting] = useState(false);
	const models = useQuery(modelsQuery);
	const canvas = useRef<CanvasHandle>(null);
	const dark = useDark();

	const meta = frontMatter(draft.source);
	const model = models.data?.find(({ id }) => id === draft.model);
	const update = (text: string) => onChange({ ...draft, source: text });
	const files = [...new Set([...draft.resources.map(({ filename }) => filename), ...draft.siteFiles])];

	// Pages like this one hold only fields, so the form takes the place of the body.
	const formOnly = !!meta && !writing && model?.hasBody === false && !meta.body.trim();
	const needsSite = settings || (!formOnly && chosenMode === "page");
	const { view, live, loading, refresh } = useSitePage(page, !!meta && needsSite);
	const missing = chosenMode === "page" && !loading && !view;
	const usable = chosenMode === "page" && (formOnly || missing) ? "write" : chosenMode;
	const mode = meta ? usable : "source";
	const shownFields = useMemo(() => textFields(draft.source), [draft.source]);

	function chooseMode(next: Mode) {
		localStorage.setItem("editor-view", next);
		if (next === "page") refresh();
		transition(() => setMode(next));
	}

	/** Link a file after the cursor's line. An upload is attached to the page as well. */
	function insertFile(filename: string, upload?: Resource) {
		if (!meta) return;
		const attached = draft.resources.find((item) => item.filename === filename);
		const replaces = upload && attached?.id !== upload.id && files.includes(filename);
		if (replaces && !confirm(ui.editor.confirmReplace(filename))) return;

		// Visitors read this text, so it comes from the file and not from the language of the editor.
		const label = filename
			.replace(/^.*\//, "")
			.replace(/\.[^.]+$/, "")
			.replace(/[[\]\\]/g, "\\$&");
		const link = (/\.(png|jpe?g|gif|webp|avif)$/i.test(filename) ? "![" : "[") + label + "]";
		const encoded = filename.split("/").map(encodeURIComponent).join("/");
		const path = encoded.replaceAll(")", "%29").replaceAll("(", "%28");
		const text = meta.body.replaceAll("\r\n", "\n");
		const cursor = canvas.current?.cursor() ?? text.length;
		const { from, to, insert } = placeBlock(text, cursor, cursor, link + "(" + path + ")");

		onChange({
			...draft,
			source: meta.writeBody(text.slice(0, from) + insert + (text.slice(to) || "\n")),
			resources: upload ? [...draft.resources.filter((item) => item.filename !== filename), upload] : draft.resources,
		});
		setMedia(false);
	}

	const fields = meta && mode !== "source" && (
		<PageFields
			meta={meta}
			model={model}
			busy={busy}
			onPage={mode === "page" && view?.site.heading ? view.site.fields : undefined}
			onChange={update}
			onSource={() => setMode("source")}
		/>
	);

	const title = meta && (
		<textarea
			aria-label={ui.editor.title}
			className={styles.title}
			rows={1}
			onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
			placeholder={ui.editor.titlePlaceholder}
			readOnly={busy}
			value={String(meta.fields.get("title")?.value ?? "")}
			onChange={(event) => update(meta.set("title", event.target.value, "text"))}
		/>
	);

	return (
		<article aria-busy={pending} className={styles.editor}>
			<header className={styles.bar}>
				<Place page={page} dirty={dirty} onChanges={onChanges} />

				<div className={styles.view}>
					<Segments
						label={ui.editor.view}
						options={[
							...(formOnly ? [] : [{ value: "page" as const, label: ui.editor.page, disabled: !meta }]),
							{ value: "write", label: ui.editor.write, disabled: !meta },
							{ value: "source", label: ui.editor.source },
						]}
						value={mode}
						onChange={chooseMode}
					/>
					<span className={styles.state} role="status">
						{busy ? ui.editor.working : dirty ? ui.editor.unsaved : notice?.kind === "saved" ? notice.text : ""}
					</span>
				</div>

				<div className={styles.actions}>
					<Button
						className={styles.save}
						disabled={busy || autosaving || (!dirty && !page.autosave)}
						onClick={() => onAction("save")}
					>
						{ui.editor.save}
					</Button>
					<Button
						primary
						disabled={busy || autosaving || page.conflict || (!dirty && page.live === page.draft)}
						onClick={() => onAction("publish")}
					>
						{ui.editor.publish}
					</Button>
					<Button icon aria-label={ui.editor.settings} aria-expanded={settings} onClick={() => setSettings(!settings)}>
						<SlidersHorizontal size={18} />
					</Button>
					{!page.conflict && (
						<Menu
							icon
							aria-label={ui.editor.more}
							disabled={busy || autosaving}
							trigger={<DotsThree size={20} weight="bold" />}
						>
							{page.live ? (
								<MenuItem disabled={dirty} onClick={() => onAction("unpublish")}>
									<EyeSlash size={17} />
									{ui.editor.unpublish}
								</MenuItem>
							) : (
								<MenuItem onClick={() => onAction("delete")}>
									<Trash size={17} />
									{ui.editor.deleteDraft}
								</MenuItem>
							)}
						</Menu>
					)}
				</div>
			</header>

			<div className={styles.notice} role="status">
				{notice?.kind === "info" && <p>{notice.text}</p>}
			</div>
			<div className={styles.failure} role="alert">
				{notice?.kind === "error" && (
					<>
						<p>{notice.text}</p>
						{dirty && !busy && <Button onClick={() => onAction("save")}>{ui.editor.retry}</Button>}
					</>
				)}
			</div>

			<div className={styles.layout} data-settings={settings || undefined}>
				<section className={styles.sheet} data-page={(mode === "page" && !!view) || undefined}>
					{mode === "page" && !view && <p role="status">{ui.pageView.loading}</p>}
					{mode === "page" && meta && view && (
						<>
							{!view.site.heading && <div className={styles.head}>{title}</div>}
							<PageView
								language={page.language}
								ref={canvas}
								view={view}
								body={meta.body}
								fields={shownFields}
								resources={draft.resources}
								files={files}
								busy={busy}
								mediaOpen={media}
								onMedia={draft.bundle ? () => setMedia(!media) : undefined}
								onUpload={onUpload}
								onChange={(text) => update(meta.writeBody(text))}
								onField={(name, value) => update(meta.set(name, value, "text"))}
							>
								{media && <Media siteFiles={draft.siteFiles} insert={insertFile} />}
							</PageView>
						</>
					)}
					{mode === "source" && (
						<div className={styles.source}>
							{!meta && <p>{ui.editor.sourceOnly}</p>}
							<CodeMirror
								theme={dark ? "dark" : "light"}
								extensions={extensions}
								minHeight="60dvh"
								readOnly={busy}
								value={draft.source.replaceAll("\r\n", "\n")}
								onChange={(text) => update(draft.source.includes("\r\n") ? text.replaceAll("\n", "\r\n") : text)}
							/>
						</div>
					)}
					{meta && mode === "write" && (
						<>
							{missing && !formOnly && (
								<p className={styles.missing}>{live?.own ? ui.pageView.unmatched : ui.pageView.missing}</p>
							)}
							{title}
							{formOnly && (
								<div className={styles.form}>
									{fields}
									<Button onClick={() => setWriting(true)}>{ui.editor.addBody}</Button>
								</div>
							)}
							{!formOnly && (
								<WritingCanvas
									ref={canvas}
									language={page.language}
									body={meta.body}
									files={files}
									busy={busy}
									mediaOpen={media}
									onMedia={draft.bundle ? () => setMedia(!media) : undefined}
									onUpload={onUpload}
									onChange={(text) => update(meta.writeBody(text))}
								>
									{media && <Media siteFiles={draft.siteFiles} insert={insertFile} />}
								</WritingCanvas>
							)}
						</>
					)}
				</section>
				{settings && (
					<PageSettings
						dirty={dirty}
						page={page}
						draft={draft}
						busy={busy}
						onClose={() => setSettings(false)}
						onUpload={onUpload}
						onChange={onChange}
						onCompare={onCompare}
					>
						{meta && (
							<SharingCard
								source={draft.source}
								meta={meta}
								live={live}
								loading={loading}
								busy={busy}
								onChange={update}
							/>
						)}
						{!formOnly && fields}
					</PageSettings>
				)}
			</div>
		</article>
	);
}

/** Where the page belongs, and the way back to the list it was opened from. */
function Place({ page, dirty, onChanges }: Pick<Props, "page" | "dirty" | "onChanges">) {
	const changed = page.live && !page.conflict && (dirty || page.draft !== page.live);
	const { library, lastList } = useWorkspace();
	const folder = topFolder(page);
	const section = siteSections(library?.pages ?? []).find((item) => item.folder === folder);

	return (
		<div className={styles.place}>
			<Link
				className={styles.back}
				to="/pages"
				search={lastList}
				aria-label={ui.shell.backToPages}
				title={ui.shell.backToPages}
			>
				<ArrowLeft size={18} />
			</Link>
			{section && (
				<Link className={styles.section} to="/pages" search={{ folder }}>
					{section.label}
				</Link>
			)}
			{changed ? <Button onClick={onChanges}>{ui.changes.show}</Button> : <StatusTag status={status(page)} />}
		</div>
	);
}
