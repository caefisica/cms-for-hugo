import { useState, useEffect } from "react";
import { request, uploadFile, type Resource } from "./client";
import { Button } from "./Button";
import { plain } from "./listSearch";
import { ViewHeader } from "./ViewHeader";
import styles from "./Media.module.css";

/** Every upload, on a page of its own. */
export function MediaView() {
	return (
		<>
			<ViewHeader title="Media" />
			<div className={styles.view}>
				<Media />
			</div>
		</>
	);
}

interface Props {
	/** Files that the site already has in the page's folder. */
	siteFiles?: string[];
	/** Without an upload, the file is one of the site's. */
	insert?(filename: string, upload?: Resource): void;
}

export function Media({ siteFiles = [], insert }: Props) {
	const [files, setFiles] = useState<(Resource & { bytes: number })[]>([]);
	const [query, setQuery] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);

	async function refresh(file?: File) {
		setBusy(true);
		setError("");
		try {
			if (file) {
				await uploadFile(file);
				setQuery("");
			}
			setFiles(await request("resources"));
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "The request failed. Try again.");
		} finally {
			setBusy(false);
		}
	}
	useEffect(() => {
		void refresh();
	}, []);

	const matches = (name: string) => plain(name).includes(plain(query.trim()));

	return (
		<section className={styles.library}>
			<input
				type="search"
				aria-label="Search files"
				placeholder="Search files…"
				value={query}
				onChange={(event) => setQuery(event.target.value)}
			/>
			<label
				className={styles.drop}
				onDragOver={(event) => event.preventDefault()}
				onDrop={(event) => {
					event.preventDefault();
					if (!busy) void refresh(event.dataTransfer.files[0]);
				}}
			>
				Drop a file or choose one to upload
				<input
					type="file"
					disabled={busy}
					onChange={(event) => {
						void refresh(event.target.files?.[0]);
						event.target.value = "";
					}}
				/>
			</label>
			<p role="alert">{error}</p>
			{busy ? "Loading files…" : !files.length ? "No uploads yet" : null}
			<div className={styles.grid}>
				{siteFiles.filter(matches).map((name) => (
					<article key={name}>
						{name}
						<small>Already in this page’s folder</small>
						<Button aria-label={"Insert " + name + " from this page’s folder"} onClick={() => insert?.(name)}>
							Insert
						</Button>
					</article>
				))}
				{files
					.filter(({ filename }) => matches(filename))
					.map((file) => {
						const url = "/admin/api/resources/" + file.id;
						return (
							<article key={file.id}>
								{/\.(png|jpe?g|gif|webp|avif)$/i.test(file.filename) && <img src={url} alt="" loading="lazy" />}
								<a download={file.filename} href={url}>
									{file.filename}
								</a>
								<small>{Math.ceil(file.bytes / 1024)} KB</small>
								{insert && (
									<Button onClick={() => insert(file.filename, { id: file.id, filename: file.filename })}>
										Insert
									</Button>
								)}
							</article>
						);
					})}
			</div>
		</section>
	);
}
