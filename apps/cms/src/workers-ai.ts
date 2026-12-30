import type { Writer } from "./publication-note.js";

const MODEL = "@cf/google/gemma-4-26b-a4b-it";

/** Runs in the CMS's own Cloudflare account, so drafts go to no other company. */
export function workersAiWriter(ai: Ai): Writer {
	return async (instructions, material) => {
		const reply = await ai.run(MODEL, {
			messages: [
				{ role: "system", content: instructions },
				{ role: "user", content: material },
			],
			max_completion_tokens: 200,
			chat_template_kwargs: { enable_thinking: false },
		});
		return (reply as ChatCompletionsOutput).choices[0]?.message.content ?? "";
	};
}
