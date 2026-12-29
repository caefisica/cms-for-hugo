import type { Resource } from "./client";
import { Bar } from "./Bar";

interface Props {
	resources: Resource[];
	busy: boolean;
	onUpload(file: File): void;
	onDetach(id: string): void;
}

export function BundleResources({ resources, busy, onUpload, onDetach }: Props) {
	return (
		<Bar as="footer">
			<label>
				Bundle resources{" "}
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
				<button key={file.id} disabled={busy} aria-label={"Detach " + file.filename} onClick={() => onDetach(file.id)}>
					{file.filename} ×
				</button>
			))}
		</Bar>
	);
}
