import { expect, test } from "bun:test";
import { shortcodeTags, writeShortcode } from "../src/shortcode";

test("rewriting a tag keeps the values that Hugo reads", () => {
	const tags = [
		'{{< details "Say \\"hi\\" > here" "open" >}}',
		'{{< pdf file="plan.pdf" title="Plan" open=true >}}',
		'{{< svg caption="Value of \\alpha, $x_1$" >}}',
		"{{% meals %}}",
	];

	for (const tag of tags) {
		const [read] = shortcodeTags("Before " + tag + " after");
		expect(writeShortcode(read)).toBe(tag);
		expect([read.start, read.end]).toEqual([7, 7 + tag.length]);
	}
	expect(shortcodeTags(tags[0])[0].params[0].value).toBe('Say "hi" > here');
});

test("a tag wraps text, closes itself or is only quoted in prose", () => {
	const block = writeShortcode({ name: "note", percent: false, params: [] }, "Read **this**\n");
	expect(block).toBe("{{< note >}}\nRead **this**\n{{< /note >}}");
	expect(shortcodeTags(block).map(({ closing }) => closing)).toEqual([false, true]);

	expect(shortcodeTags('{{< alert text="a/b" />}}')[0].params).toEqual([{ name: "text", value: "a/b", quoted: true }]);
	expect(shortcodeTags("Write {{</* note */>}}")).toEqual([]);
});
