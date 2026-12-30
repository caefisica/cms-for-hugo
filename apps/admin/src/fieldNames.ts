/** Names from Hugo and HTML that do not say what they do. */
const known: Record<string, { label: string; hint?: string }> = {
	alt: { label: "Image description", hint: "Read aloud to people who cannot see the image." },
	draft: { label: "Hide from the site" },
	expiryDate: { label: "Expiry date", hint: "The page leaves the site at the first build after this date." },
	lastmod: { label: "Last updated" },
	linkTitle: { label: "Short title", hint: "Used in menus and lists." },
	publishDate: { label: "Publish date", hint: "The page appears at the first build after this date." },
	src: { label: "File" },
	toc: { label: "Table of contents" },
	weight: { label: "Order", hint: "Lower numbers come first." },
};

export function fieldLabel(name: string) {
	if (known[name]) return known[name].label;
	const words = name
		.replace(/([a-z\d])([A-Z])/g, "$1 $2")
		.replace(/[_-]+/g, " ")
		.toLowerCase();
	return words.charAt(0).toUpperCase() + words.slice(1);
}

export function fieldHint(name: string) {
	return known[name]?.hint;
}
