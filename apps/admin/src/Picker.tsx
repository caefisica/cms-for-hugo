import { MagnifyingGlass, type Icon } from "@phosphor-icons/react";
import { useId, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { ui } from "./interfaceText";
import styles from "./Picker.module.css";

export interface Choice {
	key: string;
	label: string;
	detail: string;
	Icon: Icon;
	choose(): void;
}

interface SearchProps {
	/** Names the field. */
	input: string;
	placeholder: string;
	/** What the typed text finds, the best first. */
	choices(query: string): Choice[];
	nothing(query: string): string;
	/** Below the choices. */
	children?: ReactNode;
}

interface Props extends SearchProps {
	dialog: RefObject<HTMLDialogElement | null>;
	label: string;
	onClose?(): void;
}

/** A dialog that finds one thing from the keyboard. Each opening starts with an empty field. */
export function Picker({ dialog, label, onClose, ...search }: Props) {
	const [closed, setClosed] = useState(0);

	return (
		<dialog
			className={styles.picker}
			ref={dialog}
			aria-label={label}
			onClose={() => {
				setClosed(closed + 1);
				onClose?.();
			}}
			onClick={({ target, currentTarget }) => target === currentTarget && currentTarget.close()}
		>
			<Search key={closed} {...search} close={() => dialog.current?.close()} />
		</dialog>
	);
}

function Search({ input, placeholder, choices, nothing, children, close }: SearchProps & { close(): void }) {
	const [query, setQuery] = useState("");
	const [active, setActive] = useState(0);
	const list = useId();
	const found = choices(query);

	function choose(choice?: Choice) {
		if (!choice) return;
		close();
		choice.choose();
	}

	function move(event: KeyboardEvent) {
		const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
		if (event.key === "Enter") choose(found[active]);
		else if (step && found.length) setActive((active + step + found.length) % found.length);
		else return;
		event.preventDefault();
	}

	return (
		<>
			<div className={styles.field}>
				<MagnifyingGlass size={18} aria-hidden />
				<input
					className={styles.input}
					role="combobox"
					aria-label={input}
					aria-expanded
					aria-controls={list}
					aria-activedescendant={found[active] && list + found[active].key}
					autoComplete="off"
					placeholder={placeholder}
					value={query}
					onKeyDown={move}
					onChange={(event) => {
						setQuery(event.target.value);
						setActive(0);
					}}
				/>
				<button type="button" className={styles.close} aria-label={ui.finder.close} onClick={close}>
					Esc
				</button>
			</div>
			<ul className={styles.results} id={list} role="listbox" aria-label={ui.finder.results}>
				{found.map((choice, index) => (
					<li
						key={choice.key}
						id={list + choice.key}
						role="option"
						className={styles.result}
						aria-selected={index === active}
						ref={index === active ? (element) => element?.scrollIntoView({ block: "nearest" }) : undefined}
						onMouseMove={() => setActive(index)}
						onClick={() => choose(choice)}
					>
						<choice.Icon size={17} aria-hidden />
						<span className={styles.label}>{choice.label}</span>
						<small className={styles.detail}>{choice.detail}</small>
					</li>
				))}
			</ul>
			{!found.length && (
				<p className={styles.empty} role="status">
					{nothing(query)}
				</p>
			)}
			{children}
		</>
	);
}
