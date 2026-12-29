import { useState, useRef, type RefObject } from "react";
import { Button } from "./Button";
import styles from "./NewPage.module.css";

interface Props {
	dialog: RefObject<HTMLDialogElement | null>;
	busy: boolean;
	message: string;
	onCreate(form: FormData): void;
}

export function NewPage({ dialog, busy, message, onCreate }: Props) {
	const [custom, setCustom] = useState(false);
	const [path, setPath] = useState("");
	function suggest(title: string) {
		if (custom) return;
		const slug = title
			.normalize("NFKD")
			.toLowerCase()
			.replace(/\p{Mark}/gu, "")
			.replace(/[^\p{Letter}\p{Number}]+/gu, "-")
			.replace(/^-|-$/g, "");
		setPath(slug ? "posts/" + slug + "/index.md" : "");
	}
	const formRef = useRef<HTMLFormElement>(null);
	return (
		<dialog
			onClose={() => {
				formRef.current?.reset();
				setCustom(false);
				setPath("");
			}}
			className={styles.dialog}
			ref={dialog}
		>
			<form
				ref={formRef}
				onSubmit={(event) => {
					event.preventDefault();
					const form = new FormData(event.currentTarget);
					onCreate(form);
				}}
			>
				<h1>New page</h1>
				<label>
					Title
					<input onChange={(event) => suggest(event.target.value)} name="title" required />
				</label>
				<label>
					Path inside content/
					<input
						value={path}
						onChange={(event) => {
							setCustom(true);
							setPath(event.target.value);
						}}
						name="path"
						placeholder="blog/my-page/index.md"
						required
						pattern=".+[.]md"
					/>
				</label>
				<p role="alert">{message}</p>
				<Button type="button" onClick={() => dialog.current?.close()}>
					Cancel
				</Button>
				<Button primary disabled={busy}>
					Create draft
				</Button>
			</form>
		</dialog>
	);
}
