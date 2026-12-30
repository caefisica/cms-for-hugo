import { Segments } from "./Segments";
import { setTheme, themes, useTheme } from "./theme";

const labels = { system: "System", light: "Light", dark: "Dark" };

export function ThemeChoice() {
	return (
		<Segments
			label="Theme"
			options={themes.map((value) => ({ value, label: labels[value] }))}
			value={useTheme()}
			onChange={setTheme}
		/>
	);
}
