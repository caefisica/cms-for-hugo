import { Hexagon } from "@phosphor-icons/react";
import styles from "./Brand.module.css";

export function Brand() {
	return (
		<span className={styles.brand}>
			<span className={styles.logo}>
				<Hexagon size={32} weight="fill" />H
			</span>{" "}
			CMS for Hugo
		</span>
	);
}
