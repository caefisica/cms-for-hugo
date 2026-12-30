import { en, type Text } from "./text/en";
import { es } from "./text/es";

interface Language {
	name: string;
	/** How dates are written. */
	locale: string;
	text: Text;
}

export const interfaceLanguages = {
	en: { name: "English", locale: "en-GB", text: en },
	es: { name: "Español", locale: "es-419", text: es },
} satisfies Record<string, Language>;

export type LanguageCode = keyof typeof interfaceLanguages;

function isKnown(code: string | null | undefined): code is LanguageCode {
	return !!code && Object.hasOwn(interfaceLanguages, code);
}

/** The person's own choice, or else the first language of the browser that the interface has. */
function chosenLanguage(): LanguageCode {
	// Tests read this module outside a browser.
	const saved = globalThis.localStorage?.getItem("language");
	if (isKnown(saved)) return saved;
	const preferred = globalThis.navigator?.languages ?? [];
	return preferred.map((tag) => tag.split("-")[0]).find(isKnown) ?? "en";
}

export const languageCode = chosenLanguage();
export const { locale, text: ui }: Language = interfaceLanguages[languageCode];

/** The text is read once, so a new choice loads the page again. The browser asks first if work is unsaved. */
export function setLanguage(code: LanguageCode) {
	localStorage.setItem("language", code);
	location.reload();
}
