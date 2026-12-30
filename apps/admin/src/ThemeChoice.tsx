import { ui } from "./interfaceText";
import { Segments } from "./Segments";
import { setTheme, themes, useTheme } from "./theme";

export function ThemeChoice() {
	return (
		<Segments
			label={ui.sidebar.theme}
			options={themes.map((value) => ({ value, label: ui.sidebar.themes[value] }))}
			value={useTheme()}
			onChange={setTheme}
		/>
	);
}
