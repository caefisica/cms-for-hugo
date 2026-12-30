import { Media } from "./Media";

import { lazy, Suspense, useRef, useState, useTransition } from "react";
import { Code, SlidersHorizontal } from "@phosphor-icons/react";
import { frontMatter } from "./frontMatter";
import { placeBlock } from "./shortcodeForm";
import { WritingCanvas, type CanvasHandle } from "./WritingCanvas";
import CodeMirror from "@uiw/react-codemirror";
import { markdown } from "@codemirror/lang-markdown";
import { EditorView } from "@codemirror/view";
import { Button } from "./Button";
import { status, type Document } from "./client";
import { useQuery } from "@tanstack/react-query";
import { modelsQuery } from "./queries";

import { PageFields } from "./PageFields";
import { PageSettings } from "./PageSettings";
import { PublishBar, type PublishProps } from "./PublishBar";
import styles from "./Editor.module.css";

const Preview = lazy(() => import("./Preview").then(({ Preview }) => ({ default: Preview })));
const Blocks = lazy(() => import("./Blocks").then(({ Blocks }) => ({ default: Blocks })));

const extensions = [
	markdown(),
	EditorView.lineWrapping,
	EditorView.contentAttributes.of({ "aria-label": "Markdown source" }),
];

interface Props extends PublishProps {
	page: Document;
	draft: Document;
	onBack(): void;
	message: string;
	onChange(doc: Document): void;
	onUpload(file: File): void;
}

export function Editor({ page, draft, onBack, message, busy, dirty, onAction, onRestore, onChange, onUpload }: Props) {
	const [pending, transition] = useTransition();
	const [preview, setPreview] = useState(false);
	const [media, setMedia] = useState(false);
	const [blocks, setBlocks] = useState(false);
	const [sourceMode, setSourceMode] = useState(false);
	const [settings, setSettings] = useState(() => window.matchMedia("(min-width: 821px)").matches);
	const [writing, setWriting] = useState(false);
	const models = useQuery(modelsQuery);
	const canvas = useRef<CanvasHandle>(null);

	const meta = frontMatter(draft.source);
	const model = models.data?.find(({ id }) => id === draft.model);
	const source = sourceMode || !meta;
	const update = (text: string) => onChange({ ...draft, source: text });

	// Pages like this one hold only fields, so the form takes the place of the body.
	const formOnly = !source && !writing && model?.hasBody === false && !meta.body.trim();
	const fields = !source && (
		<PageFields meta={meta} model={model} busy={busy} onChange={update} onSource={() => setSourceMode(true)} />
	);

	return (
		<article aria-busy={pending} className={styles.editor}>
			<header className={styles.header}>
				<Button disabled={busy} onClick={onBack}>
					← Pages
				</Button>
				<small>{dirty ? "Unsaved changes" : status(page)}</small>
				<PublishBar page={page} busy={busy} dirty={dirty} onAction={onAction} onRestore={onRestore} />
			</header>
			<p className={styles.notice} role="status">
				{busy ? "Working…" : message}
			</p>
			<div className={styles.layout}>
				<section className={styles.sheet}>
					<div className={styles.controls}>
						<Button onClick={() => transition(() => setPreview(!preview))}>{preview ? "Edit" : "Preview"}</Button>
						{!preview && (
							<>
								<Button disabled={!meta} onClick={() => setSourceMode(!sourceMode)}>
									<Code size={17} />
									{source ? "Write" : "Source"}
								</Button>
								{!source && !formOnly && (
									<Button aria-pressed={blocks} onClick={() => transition(() => setBlocks(!blocks))}>
										{blocks ? "Write" : "Blocks"}
									</Button>
								)}
								{!source && !formOnly && /\/_?index\.md$/.test(draft.path) && (
									<Button disabled={busy} aria-expanded={media} onClick={() => setMedia(!media)}>Insert media</Button>
								)}
								<Button aria-expanded={settings} onClick={() => setSettings(!settings)}>
									<SlidersHorizontal size={17} />
									Settings
								</Button>
							</>
						)}
					</div>
					<Suspense fallback={null}>
						{preview ? (
							<Preview draft={draft} />
						) : (
							<>
								{media && meta && !busy && (
									<Media
										insert={(file) => {
											const existing = draft.resources.find((item) => item.filename === file.filename);
											if (existing && existing.id !== file.id && !confirm("Replace the attached file?")) return;
											const link = /\.(png|jpe?g|gif|webp|avif)$/i.test(file.filename) ? "![Image]" : "[Download]";
											const path = encodeURIComponent(file.filename).replaceAll(")", "%29").replaceAll("(", "%28");
											const text = meta.body.replaceAll("\r\n", "\n");
											const cursor = canvas.current?.cursor() ?? text.length;
											const { from, to, insert } = placeBlock(text, cursor, cursor, link + "(" + path + ")");
											const body = text.slice(0, from) + insert + (text.slice(to) || "\n");
											onChange({
												...draft,
												source: meta.writeBody(body),
												resources: [...draft.resources.filter((item) => item.filename !== file.filename), file],
											});
											setMedia(false);
										}}
									/>
								)}
								{source ? (
									<>
										{!meta && <p>Editing source directly. Writing mode requires valid YAML or TOML front matter.</p>}
										<CodeMirror
											extensions={extensions}
											height="60dvh"
											readOnly={busy}
											value={draft.source.replaceAll("\r\n", "\n")}
											onChange={(text) => update(draft.source.includes("\r\n") ? text.replaceAll("\n", "\r\n") : text)}
										/>
									</>
								) : (
									<>
										<textarea
											aria-label="Page title"
											className={styles.title}
											rows={1}
											onKeyDown={(event) => event.key === "Enter" && event.preventDefault()}
											placeholder="Add title"
											readOnly={busy}
											value={String(meta.fields.get("title")?.value ?? "")}
											onChange={(event) => update(meta.set("title", event.target.value, "text"))}
										/>
										{formOnly ? (
											<>
												{fields}
												<Button onClick={() => setWriting(true)}>Add body text</Button>
											</>
										) : blocks ? (
											<Blocks
												body={meta.body.replaceAll("\r\n", "\n")}
												busy={busy}
												onChange={(text) => update(meta.writeBody(text))}
											/>
										) : (
											<WritingCanvas
												ref={canvas}
												body={meta.body}
												files={draft.resources.map((file) => file.filename)}
												busy={busy}
												onChange={(text) => update(meta.writeBody(text))}
											/>
										)}
									</>
								)}
							</>
						)}
					</Suspense>
				</section>
				{settings && (
					<PageSettings
						dirty={dirty}
						draft={draft}
						busy={busy}
						onClose={() => setSettings(false)}
						onUpload={onUpload}
						onChange={onChange}
					>
						{!formOnly && fields}
					</PageSettings>
				)}
			</div>
		</article>
	);
}
