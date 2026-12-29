import type { ReactNode } from "react";
import styles from "./Bar.module.css";

type Props = { as: "header" | "footer" | "section"; children: ReactNode };

export function Bar({ as: Element, children }: Props) {
	const variant = Element === "header" ? styles.heading : Element === "footer" ? styles.footer : "";
	return <Element className={styles.row + " " + variant}>{children}</Element>;
}
