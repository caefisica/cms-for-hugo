import { interfaceLanguages, languageCode, setLanguage, ui, type LanguageCode } from "./interfaceText";
import { Segments } from "./Segments";

const codes = Object.keys(interfaceLanguages) as LanguageCode[];

export function LanguageChoice() {
	return (
		<Segments
			label={ui.sidebar.language}
			options={codes.map((value) => ({ value, label: interfaceLanguages[value].name }))}
			value={languageCode}
			onChange={setLanguage}
		/>
	);
}
