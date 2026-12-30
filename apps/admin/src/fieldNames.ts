import { ui } from "./interfaceText";

/** Fields whose name alone does not say what they do. The site chooses its field names, so any word can arrive here. */
function known(name: string) {
	return Object.hasOwn(ui.fields, name) ? ui.fields[name] : undefined;
}

export function fieldLabel(name: string) {
	const field = known(name);
	if (field) return field.label;
	const words = name
		.replace(/([a-z\d])([A-Z])/g, "$1 $2")
		.replace(/[_-]+/g, " ")
		.toLowerCase();
	return words.charAt(0).toUpperCase() + words.slice(1);
}

export function fieldHint(name: string) {
	return known(name)?.hint;
}
