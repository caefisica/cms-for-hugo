import { useSuspenseQuery } from "@tanstack/react-query";
import Markdown from "react-markdown";
import { request, title, type Document } from "./client";
import { frontMatter } from "./frontMatter";
import styles from "./Preview.module.css";

export function Preview({ draft }: { draft: Document }) {
	const attachments = draft.resources.map((file) => file.id);
	const { data: html } = useSuspenseQuery({
		queryKey: ["preview", draft.id, draft.source, attachments],
		queryFn: () =>
			request<string | { html: string; themed: boolean; reason?: string } | null>(
				"pages/" + draft.id + "/preview",
				"POST",
				{
					source: draft.source,
					attachments,
				},
			).catch(() => false as const),
		gcTime: 0,
	});

	const meta = frontMatter(draft.source);
	if (!html)
		return (
			<section className={styles.preview}>
				<p>
					{html === false
						? "Hugo could not render this draft. Showing Markdown instead."
						: "Markdown preview · The Hugo theme and shortcodes render during the site build."}
				</p>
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
	const worker = typeof html === "object";
	return (
		<>
			{worker &&
				(html.themed ? (
					<p>Approximate preview · Stage the page to see it as the site will show it.</p>
				) : (
					<details>
						<summary>Markdown preview · Theme unavailable</summary>
						<p>{html.reason}</p>
					</details>
				))}
			<iframe
				className={styles.frame}
				title={worker && !html.themed ? "Markdown preview" : "Hugo preview"}
				sandbox=""
				srcDoc={
					`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">` +
					(worker ? html.html : html)
				}
			/>
		</>
	);
}
