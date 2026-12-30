import styles from "./Segments.module.css";

interface Props<Value extends string> {
	/** What the choice is about, for screen readers. */
	label: string;
	options: { value: Value; label: string; disabled?: boolean }[];
	value: Value;
	onChange(value: Value): void;
}

/** A few choices side by side, of which one is on. */
export function Segments<Value extends string>({ label, options, value, onChange }: Props<Value>) {
	return (
		<div className={styles.segments} role="group" aria-label={label}>
			{options.map((option) => (
				<button
					key={option.value}
					type="button"
					className={styles.segment}
					disabled={option.disabled}
					aria-pressed={option.value === value}
					onClick={() => onChange(option.value)}
				>
					{option.label}
				</button>
			))}
		</div>
	);
}
