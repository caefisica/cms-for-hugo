import { bindings, defineContainer, defineConfig, exports } from "cf/config";

const engine = process.env.CMS_HUGO_ENGINE === "true";

const hugo = defineContainer({
	name: "hugo",
	image: { dockerfile: "../engine/Dockerfile", buildContext: "../engine" },
	maxInstances: 1,
	instanceType: "basic",
});

export default defineConfig({
	containers: engine ? [hugo] : [],
	accountId: process.env.CLOUDFLARE_ACCOUNT_ID ?? "165a663123262d8ba6c08e92cff7e056",
	worker: {
		name: "cms-for-hugo",
		compatibilityDate: "2026-12-16",
		compatibilityFlags: ["nodejs_compat"],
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
			...(engine && {
				HUGO_ENGINE: bindings.durableObject({ worker: "cms-for-hugo", exportName: "HugoEngine" }),
			}),
			CMS_STORE: bindings.durableObject({
				worker: "cms-for-hugo",
				exportName: "CmsStoreDurableObject",
			}),
			ASSETS: bindings.assets(),
		},
		exports: {
			...(engine && {
				HugoEngine: exports.durableObject({ storage: "sqlite", container: hugo }),
			}),
			CmsStoreDurableObject: exports.durableObject({
				storage: "sqlite",
			}),
		},
	},
});
