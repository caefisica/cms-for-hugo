import CodeMirror from "@uiw/react-codemirror";
import { markdown } from "@codemirror/lang-markdown";
import { EditorView } from "@codemirror/view";
import { Button } from "./Button";
import { status, title, type Document } from "./client";
import { Bar } from "./Bar";
import { BundleResources } from "./BundleResources";
import { PublishBar, type PublishProps } from "./PublishBar";
import styles from "./Editor.module.css";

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
	return (
		<article className={styles.editor}>
			<p className={styles.notice} role="status">
				{busy ? "Working…" : message}
			</p>

			<Bar as="header">
				<Button disabled={busy} onClick={onBack}>
					← Pages
				</Button>
				<div>
					<h1>{title(page)}</h1>
					<small>{page.path}</small>
				</div>
				<small>{dirty ? "Unsaved" : status(page)}</small>
			</Bar>
			<PublishBar page={page} busy={busy} dirty={dirty} onAction={onAction} onRestore={onRestore} />
			<CodeMirror
				extensions={extensions}
				height="60dvh"
				className={styles.source}
				key={page.id}
				readOnly={busy}
				value={draft.source.replaceAll("\r\n", "\n")}
				onChange={(text) => {
					onChange({ ...draft, source: page.source.includes("\r\n") ? text.replaceAll("\n", "\r\n") : text });
				}}
			/>
			{/\/_?index\.md$/.test(page.path) && (
				<BundleResources
					busy={busy}
					resources={draft.resources}
					onUpload={onUpload}
					onDetach={(id) => onChange({ ...draft, resources: draft.resources.filter((file) => file.id !== id) })}
				/>
			)}
		</article>
	);
}
