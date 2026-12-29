import { diffLines } from "diff";
import { useEffect, useRef } from "react";
import { Button } from "./Button";
import type { Document } from "./client";
import styles from "./Compare.module.css";

export function Compare({
	current,
	revision,
	close,
	restore,
}: {
	current: Document;
	revision: Document;
	close(): void;
	restore(): void;
}) {
	const dialog = useRef<HTMLDialogElement>(null);
	useEffect(() => {
		dialog.current?.showModal();
	}, []);
	const describe = (doc: Document) =>
		doc.source + "\n\nAttachments: " + doc.resources.map((item) => item.filename).join(", ");
	return (
		<dialog className={styles.compare} ref={dialog} onCancel={close}>
			<h2>Compare with selected revision</h2>
			<p>Red lines will be removed. Green lines will be restored.</p>
			<pre>
				{diffLines(describe(current), describe(revision), { timeout: 500 })?.map((part, index) => (
					<span key={index} className={part.added ? styles.add : part.removed ? styles.remove : undefined}>
						{part.value}
					</span>
				)) ?? "Comparison too large"}
			</pre>
			<Button onClick={close}>Cancel</Button>{" "}
			<Button primary onClick={restore}>
				Restore as draft
			</Button>
		</dialog>
	);
}
