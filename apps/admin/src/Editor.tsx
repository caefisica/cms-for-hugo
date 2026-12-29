import { status, type Document } from "./client";
import { Bar } from "./Bar";
import { BundleResources } from "./BundleResources";
import { PublishBar, type PublishProps } from "./PublishBar";
import styles from "./Editor.module.css";

interface Props extends PublishProps {
	page?: Document;
	draft?: Document;
	ready: boolean;
	canImport?: boolean;
	message: string;
	onChange(doc: Document): void;
	onUpload(file: File): void;
}

export function Editor({
	page,
	draft,
	ready,
	canImport,
	message,
	busy,
	dirty,
	onAction,
	onRestore,
	onChange,
	onUpload,
}: Props) {
	return (
		<article className={styles.editor}>
			<p className={styles.notice} role="status">
				{busy ? "Working…" : message}
			</p>
			{page && draft ? (
				<>
					<Bar as="header">
						<h1>{page.path}</h1>
						<small>{dirty ? "Unsaved" : status(page)}</small>
					</Bar>
					<PublishBar page={page} busy={busy} dirty={dirty} onAction={onAction} onRestore={onRestore} />
					<textarea
						className={styles.source}
						key={page.id}
						readOnly={busy}
						value={draft.source}
						aria-label="Markdown source"
						spellCheck={false}
						onChange={(event) => {
							const text = event.target.value;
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
				</>
			) : (
				ready && (
					<section className={styles.empty}>
						<h1>Start with a Hugo page</h1>
						<p>
							{canImport
								? "Import your content directory or create a new page."
								: "Create a new page to start writing."}
						</p>
					</section>
				)
			)}
		</article>
	);
}
