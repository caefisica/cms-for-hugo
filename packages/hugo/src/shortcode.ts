export interface ShortcodeParam {
	/** Null for a positional value. Hugo does not allow both sorts in one tag. */
	name: string | null;
	value: string;
	/** Hugo reads a bare `true` as a boolean and `"true"` as text. */
	quoted: boolean;
}

export interface ShortcodeTag {
	name: string;
	/** Written as `{{% name %}}` instead of `{{< name >}}`. */
	percent: boolean;
	params: ShortcodeParam[];
}

export interface PlacedShortcodeTag extends ShortcodeTag {
	closing: boolean;
	start: number;
	end: number;
}

/** Whether the shortcode is one of Hugo's own that give the address of a page. They go inside a Markdown link. */
export function isLinkHelper(name: string) {
	return name === "ref" || name === "relref";
}

// \x60 is a backtick, which starts a raw value.
const quotedValue = String.raw`"(?:\\"|[^"])*"|\x60[^\x60]*\x60`;
const tagPattern = new RegExp(String.raw`\{\{([<%])\s*(/?)\s*(\w[\w./-]*)((?:${quotedValue}|[^"\x60])*?)[>%]\}\}`, "g");
const paramPattern = new RegExp(String.raw`(?:([\w-]+)=)?(?:(${quotedValue})|([^\s"\x60]+))`, "g");

/** Hugo unescapes `\"` and keeps every other backslash, as in LaTeX. */
function unquote(text: string) {
	const content = text.slice(1, -1);
	return text.startsWith('"') ? content.replaceAll('\\"', '"') : content;
}

function quote(value: string) {
	const line = value.replace(/\s*\n\s*/g, " ");
	if (line.endsWith("\\") && !line.includes("`")) return "`" + line + "`";
	return '"' + line.replaceAll('"', '\\"') + '"';
}

function readParams(text: string): ShortcodeParam[] {
	const withoutSlash = text.replace(/(^|\s)\/\s*$/, "");
	return [...withoutSlash.matchAll(paramPattern)].map(([, name, quoted, bare]) => ({
		name: name ?? null,
		value: quoted === undefined ? bare : unquote(quoted),
		quoted: quoted !== undefined,
	}));
}

/** Find every opening and closing tag. A tag that Hugo's comment marks escape is plain text. */
export function shortcodeTags(source: string): PlacedShortcodeTag[] {
	return [...source.matchAll(tagPattern)].map((match) => {
		const [text, delimiter, slash, name, params] = match;
		return {
			name,
			percent: delimiter === "%",
			params: readParams(params),
			closing: slash === "/",
			start: match.index,
			end: match.index + text.length,
		};
	});
}

/** Write an opening tag, and with `inner` also the text it wraps and its closing tag. */
export function writeShortcode({ name, percent, params }: ShortcodeTag, inner?: string, separator = "\n") {
	const [open, close] = percent ? ["{{%", "%}}"] : ["{{<", ">}}"];
	const values = params.map((param) => {
		const bare = !param.quoted && /^[^\s"`=<>%/]+$/.test(param.value);
		return (param.name === null ? "" : param.name + "=") + (bare ? param.value : quote(param.value));
	});

	const tag = [open, name, ...values, close].join(" ");
	return inner === undefined ? tag : [tag, inner.trim(), `${open} /${name} ${close}`].join(separator);
}
