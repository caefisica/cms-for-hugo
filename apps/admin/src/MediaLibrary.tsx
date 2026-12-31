import { FileText } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "./Button";
import type { MediaFile } from "./client";
import { ui } from "./interfaceText";
import { plain } from "./listSearch";
import styles from "./MediaLibrary.module.css";
import { mediaQuery } from "./queries";
import { Segments } from "./Segments";
import { ViewHeader } from "./ViewHeader";

const PER_SCREEN = 120;

type Kind = "all" | "images" | "documents";

/** The images and documents of the whole site, each with the page that has it. */
export function MediaLibrary() {
	const { data, error, isPending } = useQuery(mediaQuery);
	const [query, setQuery] = useState("");
	const [kind, setKind] = useState<Kind>("all");
	const [shown, setShown] = useState(PER_SCREEN);

	const all = data ?? [];
	const files = all.filter((file) => isKind(file, kind) && matches(file, query));

	function choose(next: { query?: string; kind?: Kind }) {
		setQuery(next.query ?? query);
		setKind(next.kind ?? kind);
		setShown(PER_SCREEN);
	}

	return (
		<>
			<ViewHeader title={ui.views.media} count={data && files.length} />

			<div className={styles.filters}>
				<input
					type="search"
					className={styles.search}
					aria-label={ui.mediaLibrary.search}
					placeholder={ui.mediaLibrary.search}
					value={query}
					onChange={(event) => choose({ query: event.target.value })}
				/>
				<Segments
					label={ui.mediaLibrary.kind}
					options={[
						{ value: "all", label: ui.mediaLibrary.all },
						{ value: "images", label: ui.mediaLibrary.images },
						{ value: "documents", label: ui.mediaLibrary.documents },
					]}
					value={kind}
					onChange={(next) => choose({ kind: next })}
				/>
			</div>
			<p className={styles.help}>{ui.mediaLibrary.help}</p>

			<ul className={styles.grid}>
				{files.slice(0, shown).map((file) => (
					<FileCard key={(file.path ?? file.page?.id) + file.source} file={file} />
				))}
			</ul>

			{isPending && <p className={styles.empty}>{ui.media.loading}</p>}
			{error && (
				<p className={styles.empty} role="alert">
					{error.message}
				</p>
			)}
			{data && !files.length && (
				<p className={styles.empty}>{all.length ? ui.mediaLibrary.noMatch : ui.mediaLibrary.empty}</p>
			)}
			{files.length > shown && (
				<div className={styles.more}>
					<Button onClick={() => setShown(shown + PER_SCREEN)}>{ui.mediaLibrary.more}</Button>
				</div>
			)}
		</>
	);
}

function isKind(file: MediaFile, kind: Kind) {
	return kind === "all" || file.image === (kind === "images");
}

function matches(file: MediaFile, query: string) {
	const text = plain([file.path ?? file.filename, file.page?.title].join(" "));
	return plain(query)
		.split(/\s+/)
		.every((word) => text.includes(word));
}

function FileCard({ file }: { file: MediaFile }) {
	const { filename, path, page } = file;
	const address = "/admin/api/" + file.source;
	const extension = filename.split(".").pop()!.toUpperCase();

	return (
		<li className={styles.card}>
			<a className={styles.file} href={address} target="_blank" rel="noreferrer" title={path ?? filename}>
				<span className={styles.picture}>
					{file.image ? (
						<img src={address} alt="" loading="lazy" decoding="async" />
					) : (
						<span className={styles.document}>
							<FileText size={32} weight="light" aria-hidden />
							{extension}
						</span>
					)}
				</span>
				<span className={styles.name}>{filename}</span>
			</a>
			{page ? (
				<Link className={styles.page} to="/pages/$id" params={{ id: page.id }} title={page.title}>
					{page.title}
				</Link>
			) : (
				<span className={styles.shared}>{ui.mediaLibrary.shared(path!.slice(0, path!.lastIndexOf("/")))}</span>
			)}
			{!path && <span className={styles.draft}>{ui.mediaLibrary.draft}</span>}
		</li>
	);
}
