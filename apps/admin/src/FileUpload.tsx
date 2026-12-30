import { useState } from "react";
import styles from "./FileUpload.module.css";

interface Props {
	label: string;
	busy: boolean;
	onUpload(file: File): Promise<void>;
}

export function FileUpload({ label, busy, onUpload }: Props) {
	const [uploading, setUploading] = useState("");
	const [error, setError] = useState("");

	async function upload(file: File) {
		setUploading(file.name);
		setError("");
		try {
			await onUpload(file);
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : "The upload failed. Try again.");
		} finally {
			setUploading("");
		}
	}

	return (
		<div className={styles.upload}>
			<label className={styles.label}>
				{label}
				<input
					type="file"
					className={styles.input}
					aria-disabled={busy}
					onClick={(event) => busy && event.preventDefault()}
					onChange={(event) => {
						const file = event.target.files?.[0];
						if (file && !busy) void upload(file);
						event.target.value = "";
					}}
				/>
			</label>
			<small role="status">{uploading && "Uploading " + uploading + "…"}</small>
			<p role="alert" className={styles.error}>
				{error}
			</p>
		</div>
	);
}
