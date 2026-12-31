import { useEffect, useRef, type ReactNode } from "react";
import { Button } from "./Button";
import { ui } from "./interfaceText";
import styles from "./ChangesDialog.module.css";

interface Props {
	heading: string;
	children: ReactNode;
	/** What the person can do about the changes. */
	action?: ReactNode;
	onClose(): void;
}

export function ChangesDialog({ heading, children, action, onClose }: Props) {
	const dialog = useRef<HTMLDialogElement>(null);
	useEffect(() => dialog.current?.showModal(), []);

	return (
		<dialog className={styles.dialog} ref={dialog} aria-label={heading} onClose={onClose}>
			<h1 className={styles.heading}>{heading}</h1>
			<div className={styles.changes} tabIndex={0} role="group" aria-label={ui.changes.heading}>
				{children}
			</div>
			<div className={styles.actions}>
				<Button onClick={() => dialog.current?.close()}>{action ? ui.cancel : ui.close}</Button>
				{action}
			</div>
		</dialog>
	);
}
