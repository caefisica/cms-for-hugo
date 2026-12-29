import { parse as parseYaml } from "yaml";
import { parse as parseToml } from "smol-toml";

export function metadata(source: string) {
	const header = source.match(/^(---|\+\+\+)\r?\n([\s\S]*?)\r?\n\1(?:\r?\n|$)/);
	if (!header) return {};

	try {
		const fields = header[1] === "---" ? parseYaml(header[2]) : parseToml(header[2]);
		return {
			title: typeof fields?.title === "string" ? fields.title : undefined,
			hidden: fields?.draft === true,
		};
	} catch {
		return { invalid: true };
	}
}
