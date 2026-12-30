import { useSuspenseQuery } from "@tanstack/react-query";
import Markdown from "react-markdown";
import { request, title, type Document } from "./client";
import { frontMatter } from "./frontMatter";
import { ui } from "./interfaceText";
import styles from "./Preview.module.css";

/** The page as Hugo renders it, or its text alone where Hugo cannot run. */
export function Preview({ draft }: { draft: Document }) {
	const attachments = draft.resources.map((file) => file.id);
	const { data: html } = useSuspenseQuery({
		queryKey: ["preview", draft.id, draft.source, attachments],
		queryFn: () =>
			request<string | null>("pages/" + draft.id + "/preview", "POST", { source: draft.source, attachments }).catch(
				() => false as const,
			),
		gcTime: 0,
	});

	if (!html) return <TextPreview draft={draft} failed={html === false} />;
	return (
		<iframe
			className={styles.frame}
			title={ui.preview.frame}
			sandbox=""
			srcDoc={
				`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">` +
				html
			}
		/>
	);
}

function TextPreview({ draft, failed }: { draft: Document; failed: boolean }) {
	const meta = frontMatter(draft.source);

	return (
		<section className={styles.preview}>
			<p>{failed ? ui.preview.failed : ui.preview.textOnly}</p>
			<h1>{String(meta?.fields.get("title")?.value ?? title(draft))}</h1>
			<Markdown
				components={{
					img: ({ src, alt }) => {
						const file = draft.resources.find((item) => encodeURIComponent(item.filename) === src);
						return file ? <img alt={alt} src={"/admin/api/resources/" + file.id} /> : <span>{alt || ui.image}</span>;
					},
					a: ({ children }) => <span>{children}</span>,
				}}
			>
				{meta?.body ?? draft.source}
			</Markdown>
		</section>
	);
}
