import { useSyncExternalStore } from "react";

export const themes = ["system", "light", "dark"] as const;
export type Theme = (typeof themes)[number];

const systemDark = window.matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();
systemDark.addEventListener("change", notify);

function notify() {
	for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => void listeners.delete(listener);
}

function readTheme(): Theme {
	return themes.find((theme) => theme === localStorage.getItem("theme")) ?? "system";
}

function isDark() {
	const theme = readTheme();
	return theme === "system" ? systemDark.matches : theme === "dark";
}

/** The colours are light-dark() pairs, so the page's color-scheme picks them all. */
export function applyTheme() {
	const theme = readTheme();
	document.documentElement.style.colorScheme = theme === "system" ? "" : theme;
}

export function setTheme(theme: Theme) {
	localStorage.setItem("theme", theme);
	applyTheme();
	notify();
}

export function useTheme() {
	return useSyncExternalStore(subscribe, readTheme);
}

export function useDark() {
	return useSyncExternalStore(subscribe, isDark);
}
