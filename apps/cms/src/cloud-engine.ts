import { hugoEngine } from "./engine.js";
import type { siteSnapshot } from "./github-api.js";

export function cloudEngine(service: Pick<Fetcher, "fetch">, snapshot: () => ReturnType<typeof siteSnapshot>) {
	return hugoEngine(async (operation, body) => {
		const site = await snapshot();
		const headers = { "X-Commit": site.commit };
		const run = () => service.fetch("http://engine/" + operation, { method: "POST", headers, body });

		let response = await run();
		if (response.status === 412) {
			await response.body?.cancel();
			const uploaded = await service.fetch("http://engine/site", {
				method: "PUT",
				headers,
				body: await site.archive(),
			});
			if (!uploaded.ok) throw new Error("Hugo could not load the site archive");
			response = await run();
		}

		if (!response.ok) throw new Error("Hugo " + operation + " failed: " + (await response.text()).slice(0, 1500));
		return response.json();
	});
}
