import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
	accountId: process.env.CLOUDFLARE_ACCOUNT_ID ?? "165a663123262d8ba6c08e92cff7e056",
	worker: {
		name: "cms-for-hugo",
		compatibilityDate: "2026-12-16",
		compatibilityFlags: [
			"nodejs_compat",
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
				worker: "cms-for-hugo",
				exportName: "CmsStoreDurableObject",
			}),
			ASSETS: bindings.assets(),
		},
		exports: {
			CmsStoreDurableObject: exports.durableObject({
				storage: "sqlite",
			}),
		},
	},
});
