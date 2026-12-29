import { workerPreview } from "../../cms/src/worker-preview";

export default {
	async fetch(request: Request) {
		const source = await request.text();
		const files = [{ filename: "art.png", data: new Uint8Array([1, 2, 3]) }];
		return Response.json(
			await workerPreview(decodeURIComponent(new URL(request.url).pathname.slice(1)), source, files),
		);
	},
};
