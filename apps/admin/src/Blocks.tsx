import { fromMarkdown } from "mdast-util-from-markdown";
import { ArrowUp, ArrowDown, Trash, Copy } from "@phosphor-icons/react";
import { Button } from "./Button";
import styles from "./Blocks.module.css";

const examples = {
	Paragraph: "Text",
	Heading: "## Heading",
	Quote: "> Quote",
	List: "- Item",
	Code: "```\nCode\n```",
	Image: "![Description](image.jpg)",
	Shortcode: '{{< figure src="image.jpg" >}}',
};

export function Blocks({ body, busy, onChange }: { body: string; busy: boolean; onChange(text: string): void }) {
	const nodes = fromMarkdown(body).children.map((node) => ({
		type: node.type,
		start: node.position!.start.offset!,
		end: node.position!.end.offset!,
	}));
	const text = (node: (typeof nodes)[number]) => body.slice(node.start, node.end);
	function swap(index: number) {
		const first = nodes[index];
		const second = nodes[index + 1];
		const between = body.slice(first.end, second.start);
		onChange(body.slice(0, first.start) + text(second) + between + text(first) + body.slice(second.end));
	}

	return (
		<fieldset className={styles.blocks} disabled={busy}>
			{nodes.map((node, index) => {
				const value = text(node);
				const replace = (newText: string) => onChange(body.slice(0, node.start) + newText + body.slice(node.end));
				return (
					<section key={index}>
						<header>
							<strong>{value.startsWith("{{") ? "Shortcode" : node.type}</strong>
							<Button disabled={!index} aria-label="Move up" onClick={() => swap(index - 1)}>
								<ArrowUp />
							</Button>
							<Button disabled={index === nodes.length - 1} aria-label="Move down" onClick={() => swap(index)}>
								<ArrowDown />
							</Button>
							<Button aria-label="Duplicate block" onClick={() => replace(value + "\n\n" + value)}>
								<Copy />
							</Button>
							<Button
								aria-label="Remove block"
								onClick={() => {
									if (confirm("Remove this block?")) replace("");
								}}
							>
								<Trash />
							</Button>
						</header>
						<textarea
							aria-label={"Block " + (index + 1)}
							rows={Math.min(14, Math.max(2, value.split("\n").length))}
							value={value}
							onChange={(event) => replace(event.target.value)}
						/>
					</section>
				);
			})}
			<select
				aria-label="Add block"
				value=""
				onChange={(event) => onChange(body.trimEnd() + "\n\n" + event.target.value + "\n")}
			>
				<option value="" disabled>
					Add block…
				</option>
				{Object.entries(examples).map(([label, value]) => (
					<option key={label} value={value}>
						{label}
					</option>
				))}
			</select>
		</fieldset>
	);
}
