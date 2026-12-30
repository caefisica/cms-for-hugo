import type { Resource } from "./client";
import { Button } from "./Button";
import styles from "./BundleResources.module.css";

interface Props {
	resources: Resource[];
	busy: boolean;
	onUpload(file: File): void;
	onDetach(id: string): void;
}

export function BundleResources({ resources, busy, onUpload, onDetach }: Props) {
	return (
		<section className={styles.files} aria-label="Page files">
			<label className={styles.label}>
				Add a file to this page
				<input
					type="file"
					disabled={busy}
					onChange={(event) => {
						const file = event.target.files?.[0];
						if (file) onUpload(file);
						event.target.value = "";
					}}
				/>
			</label>
			{resources.map((file) => (
				<div key={file.id} className={styles.file}>
					{file.filename}
					<Button disabled={busy} aria-label={"Remove " + file.filename} onClick={() => onDetach(file.id)}>
						Remove
					</Button>
				</div>
			))}
		</section>
	);
}
