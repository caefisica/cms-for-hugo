import { useState, useEffect } from "react";
import { request, type Resource } from "./client";
import { Button } from "./Button";
import styles from "./Media.module.css";

export function Media({ insert }: { insert?: (file: Resource) => void }) {
	const [files, setFiles] = useState<(Resource & { bytes: number })[]>([]);
	const [query, setQuery] = useState("");
	const [error, setError] = useState("");
	const [busy, setBusy] = useState(false);

	async function refresh(file?: File) {
		setBusy(true);
		setError("");
		try {
			if (file) {
				const form = new FormData();
				form.set("file", file);
				await request("resources", "POST", form);
				setQuery("");
			}
			setFiles(await request("resources"));
		} catch (cause) {
			setError(String(cause));
		} finally {
			setBusy(false);
		}
	}
	useEffect(() => {
		void refresh();
	}, []);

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
				{files
					.filter((file) => file.filename.toLowerCase().includes(query.toLowerCase()))
					.map((file) => {
						const url = "/admin/api/resources/" + file.id;
						return (
							<article key={file.id}>
								{/\.(png|jpe?g|gif|webp|avif)$/i.test(file.filename) && <img src={url} alt="" loading="lazy" />}
								<a download={file.filename} href={url}>
									{file.filename}
								</a>
								<small>{Math.ceil(file.bytes / 1024)} KB</small>
								{insert && <Button onClick={() => insert(file)}>Insert</Button>}
							</article>
						);
					})}
			</div>
		</section>
	);
}
