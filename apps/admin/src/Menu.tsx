import { useId, type ComponentProps, type ReactNode } from "react";
import { Button } from "./Button";
import styles from "./Menu.module.css";

interface Props extends ComponentProps<typeof Button> {
	/** What the button shows. */
	trigger: ReactNode;
}

/** A button that opens a short list of actions. The browser closes it with Escape or a press outside. */
export function Menu({ trigger, children, ...button }: Props) {
	const id = useId();

	return (
		<>
			<Button {...button} type="button" popoverTarget={id}>
				{trigger}
			</Button>
			<div
				id={id}
				popover="auto"
				className={styles.menu}
				onClick={({ target, currentTarget }) => {
					if (target instanceof Element && target.closest("[data-closes]")) currentTarget.hidePopover();
				}}
			>
				{children}
			</div>
		</>
	);
}

/** One action. It closes the menu, and focus returns to the button that opened it. */
export function MenuItem(props: ComponentProps<"button">) {
	return <button type="button" data-closes className={styles.item} {...props} />;
}
