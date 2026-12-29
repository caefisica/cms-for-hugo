type PortableValue = unknown;

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function escapeMarkdownText(text: string): string {
	return text.replace(/([\\`*_[\]])/g, "\\$1");
}

function inlineMarkdown(block: Record<string, unknown>): string {
	const children = Array.isArray(block.children) ? block.children : [];
	const markDefs = new Map<string, Record<string, unknown>>();
	if (Array.isArray(block.markDefs)) {
		for (const markDef of block.markDefs) {
			if (isRecord(markDef) && typeof markDef._key === "string") markDefs.set(markDef._key, markDef);
		}
	}

	return children
		.map((child) => {
			if (!isRecord(child) || typeof child.text !== "string") return "";
			let text = escapeMarkdownText(child.text);
			const marks = Array.isArray(child.marks) ? child.marks.filter((m): m is string => typeof m === "string") : [];
			let link: string | undefined;
			for (const mark of marks) {
				const definition = markDefs.get(mark);
				if (definition?._type === "link" && typeof definition.href === "string") {
					link = definition.href;
					continue;
				}
				if (mark === "strong") text = `**${text}**`;
				else if (mark === "em") text = `*${text}*`;
				else if (mark === "code") text = `\`${child.text.replace(/`/g, "\\`")}\``;
				else if (mark === "underline") text = `<u>${text}</u>`;
			}
			if (link) text = `[${text}](${link})`;
			return text;
		})
		.join("");
}

function quoteYamlish(value: unknown): string {
	if (typeof value === "boolean" || typeof value === "number") return String(value);
	return JSON.stringify(String(value));
}

export function renderShortcode(block: Record<string, unknown>): string {
	const name = typeof block.name === "string" ? block.name : typeof block.shortcode === "string" ? block.shortcode : "";
	if (!name) return "";
	const attributes = isRecord(block.attributes) ? block.attributes : {};
	const args = Object.entries(attributes)
		.sort(([a], [b]) => a.localeCompare(b))
		.map(([key, value]) => `${key}=${quoteYamlish(value)}`)
		.join(" ");
	const open = `{{< ${name}${args ? ` ${args}` : ""} >}}`;
	const inner = typeof block.innerMarkdown === "string" ? block.innerMarkdown : typeof block.body === "string" ? block.body : "";
	if (!inner) return open;
	return `${open}\n${inner}\n{{< /${name} >}}`;
}

function blockMarkdown(block: Record<string, unknown>): string {
	const type = typeof block._type === "string" ? block._type : "block";
	if (type === "rawMarkdown") return typeof block.markdown === "string" ? block.markdown.trimEnd() : "";
	if (type === "shortcode") return renderShortcode(block);
	if (type === "image") {
		const src = typeof block.src === "string" ? block.src : typeof block.url === "string" ? block.url : "";
		if (!src) return "";
		const alt = typeof block.alt === "string" ? block.alt : "";
		return `![${alt.replace(/[[\]\\]/g, "\\$&")}](${src})`;
	}
	if (type !== "block") return "";

	const text = inlineMarkdown(block);
	if (!text.trim()) return "";
	if (block.listItem === "bullet") {
		const level = typeof block.level === "number" && block.level > 1 ? block.level : 1;
		return `${"  ".repeat(level - 1)}- ${text}`;
	}
	if (block.listItem === "number") {
		const level = typeof block.level === "number" && block.level > 1 ? block.level : 1;
		return `${"  ".repeat(level - 1)}1. ${text}`;
	}
	switch (block.style) {
		case "h1":
			return `# ${text}`;
		case "h2":
			return `## ${text}`;
		case "h3":
			return `### ${text}`;
		case "h4":
			return `#### ${text}`;
		case "h5":
			return `##### ${text}`;
		case "h6":
			return `###### ${text}`;
		case "blockquote":
			return text
				.split("\n")
				.map((line) => `> ${line}`)
				.join("\n");
		default:
			return text;
	}
}

export function portableTextToMarkdown(value: PortableValue): string {
	if (typeof value === "string") return value.trimEnd();
	if (!Array.isArray(value)) return "";
	return value
		.map((block) => (isRecord(block) ? blockMarkdown(block) : ""))
		.filter(Boolean)
		.join("\n\n")
		.trimEnd();
}

export function markdownToPortableText(markdown: string): Array<Record<string, unknown>> {
	if (!markdown.trim()) return [];
	return [{ _type: "rawMarkdown", markdown }];
}
