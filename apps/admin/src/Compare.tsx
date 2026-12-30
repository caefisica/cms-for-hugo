import { diffLines } from "diff";
import { useEffect, useRef } from "react";
import { Button } from "./Button";
import type { Document } from "./client";
import { ui } from "./interfaceText";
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
		doc.source + "\n\n" + ui.history.attachments + ": " + doc.resources.map((item) => item.filename).join(", ");
	return (
		<dialog className={styles.compare} ref={dialog} onCancel={close}>
			<h2>{ui.history.compare}</h2>
			<p>{ui.history.legend}</p>
			<pre>
				{diffLines(describe(current), describe(revision), { timeout: 500 })?.map((part, index) => (
					<span key={index} className={part.added ? styles.add : part.removed ? styles.remove : undefined}>
						{part.value}
					</span>
				)) ?? ui.history.tooLarge}
			</pre>
			<Button onClick={close}>{ui.cancel}</Button>{" "}
			<Button primary onClick={restore}>
				{ui.history.restore}
			</Button>
		</dialog>
	);
}
