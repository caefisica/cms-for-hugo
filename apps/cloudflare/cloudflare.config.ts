import { bindings, defineConfig, exports } from "cf/config";

// Each site has its own Worker, so its drafts and passkeys stay in its own Durable Object.
const workerName = process.env.CMS_FOR_HUGO_WORKER || "cms-for-hugo";

export default defineConfig({
	accountId: process.env.CLOUDFLARE_ACCOUNT_ID ?? "165a663123262d8ba6c08e92cff7e056",
	worker: {
		name: workerName,
		compatibilityDate: "2026-12-16",
		compatibilityFlags: [
			"nodejs_compat",
			// The CMS reads its site's pages, and both can be Workers under one workers.dev name.
			"global_fetch_strictly_public",
		],
		entrypoint: "../cms/src/cloudflare.ts",
		observability: {
			enabled: true,
			logs: {
				enabled: true,
				headSamplingRate: 1,
				persist: true,
				invocationLogs: true,
			},
		},
		assets: {
			runWorkerFirst: true,
		},
		env: {
			CMS_STORE: bindings.durableObject({
				worker: workerName,
				exportName: "CmsStoreDurableObject",
			}),
			ASSETS: bindings.assets(),
			AI: bindings.ai(),
		},
		exports: {
			CmsStoreDurableObject: exports.durableObject({
				storage: "sqlite",
			}),
		},
	},
});
