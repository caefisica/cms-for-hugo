import { FileText, GlobeSimple } from "@phosphor-icons/react";
import { useEffect, useRef } from "react";
import { Button } from "./Button";
import { title, type Page } from "./client";
import { pageAddress, webAddress } from "./contentLinks";
import { searchPages } from "./listSearch";
import { Picker, type Choice } from "./Picker";
import { ui } from "./interfaceText";
import styles from "./LinkDialog.module.css";

const MAX_PAGES = 12;

interface Props {
	/** The pages that a link can go to. */
	pages: Page[];
	/** Where the link goes now. Absent for a new link. */
	current?: string;
	/** The name is for a link that has no text yet. */
	onChoose(address: string, name: string): void;
	onRemove(): void;
	onClose(): void;
}

/** Finds the page that a link goes to, or takes a web address. */
export function LinkDialog({ pages, current, onChoose, onRemove, onClose }: Props) {
	const dialog = useRef<HTMLDialogElement>(null);

	useEffect(() => dialog.current?.showModal(), []);

	function choices(query: string): Choice[] {
		const address = webAddress(query);
		const web: Choice = {
			key: "web",
			label: query.trim(),
			detail: ui.link.web,
			Icon: GlobeSimple,
			choose: () => onChoose(address!, query.trim()),
		};
		const found = searchPages(pages, query, MAX_PAGES).map((page) => ({
			key: page.id,
			label: title(page),
			detail: page.path.slice("content/".length),
			Icon: FileText,
			choose: () => onChoose(pageAddress(page), title(page)),
		}));
		return address ? [web, ...found] : found;
	}

	function remove() {
		dialog.current?.close();
		onRemove();
	}

	return (
		<Picker
			dialog={dialog}
			label={current === undefined ? ui.link.add : ui.link.change}
			input={ui.link.input}
			placeholder={ui.link.placeholder}
			choices={choices}
			nothing={ui.link.nothing}
			onClose={onClose}
		>
			{current !== undefined && (
				<div className={styles.current}>
					<p className={styles.address}>{ui.link.goesTo(current)}</p>
					<Button type="button" onClick={remove}>
						{ui.link.remove}
					</Button>
				</div>
			)}
		</Picker>
	);
}
