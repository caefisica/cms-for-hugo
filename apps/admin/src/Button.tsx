import type { ComponentProps } from "react";
import styles from "./Button.module.css";

type Props = ComponentProps<"button"> & { primary?: boolean };

export function Button({ primary, ...props }: Props) {
	return <button {...props} className={primary ? styles.primary : props.className} />;
}
