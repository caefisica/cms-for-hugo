import type { ComponentProps } from "react";
import styles from "./Button.module.css";

type Props = ComponentProps<"button"> & {
	primary?: boolean;
	/** Holds only an icon, so it also needs an aria-label. */
	icon?: boolean;
};

export function Button({ primary, icon, ...props }: Props) {
	return (
		<button
			{...props}
			title={props.title ?? (icon ? props["aria-label"] : undefined)}
			className={[styles.button, primary && styles.primary, icon && styles.icon, props.className]
				.filter(Boolean)
				.join(" ")}
		/>
	);
}
