import { useEffect, useState } from "react";
import Markdown from "react-markdown";
import { request, title, type Document } from "./client";
import { frontMatter } from "./frontMatter";
import styles from "./Preview.module.css";

export function Preview({ draft }: { draft: Document }) {
	const [html, setHtml] = useState<string | null>();
	const [error, setError] = useState("");
	const meta = frontMatter(draft.source);

	useEffect(() => {
		let active = true;
		request<string | null>("pages/" + draft.id + "/preview", "POST", {
			source: draft.source,
			attachments: draft.resources.map((file) => file.id),
		})
			.then((result) => {
				if (active) setHtml(result);
			})
			.catch(() => {
				if (active) setError("Hugo could not render this draft. Showing Markdown instead.");
			});
		return () => {
			active = false;
		};
	}, [draft]);

	if (error || html === null)
		return (
			<section className={styles.preview}>
				<p>{error || "Markdown preview · The Hugo theme and shortcodes render during the site build."}</p>
				<h1>{String(meta?.fields.get("title")?.value ?? title(draft))}</h1>
				<Markdown
					components={{
						img: ({ src, alt }) => {
							const file = draft.resources.find((item) => encodeURIComponent(item.filename) === src);
							return file ? <img alt={alt} src={"/admin/api/resources/" + file.id} /> : <span>{alt || "Image"}</span>;
						},
						a: ({ children }) => <span>{children}</span>,
					}}
				>
					{meta?.body ?? draft.source}
				</Markdown>
			</section>
		);
	if (!html) return <p>Rendering preview…</p>;
	return (
		<iframe
			className={styles.frame}
			title="Hugo preview"
			sandbox=""
			srcDoc={
				`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">` +
				html
			}
		/>
	);
}
