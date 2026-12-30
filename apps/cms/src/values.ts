const longText = 90;
const maxSuggestions = 100;

/** List the distinct values, most used first. */
export function ranked<T>(values: T[]) {
	const counts = new Map<T, number>();
	for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
	return [...counts].sort((a, b) => b[1] - a[1]).map(([value]) => value);
}

export function isLong(text: string) {
	return text.length > longText || text.includes("\n");
}

/** Offer earlier values only when pages reuse them. A title is new on every page. */
export function reusedValues(values: string[]) {
	const used = values.filter(Boolean);
	const distinct = ranked(used);
	return distinct.length <= used.length / 2 ? distinct.slice(0, maxSuggestions) : [];
}
