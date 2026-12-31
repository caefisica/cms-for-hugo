import { bindings, defineConfig, exports } from "cf/config";

// Each site has its own Worker, so its drafts and passkeys stay in its own Durable Object.
const workerName = process.env.CMS_FOR_HUGO_WORKER || "cms-for-hugo";

/** The CMS's own hostname. A workers.dev address needs no domain, because Cloudflare provides it. */
function customDomain(origin: string | undefined) {
	if (!origin) return undefined;
	const { hostname } = new URL(origin);
	return hostname.endsWith(".workers.dev") ? undefined : hostname;
}

const domain = customDomain(process.env.CMS_ADMIN_ORIGIN);

export default defineConfig({
	accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
	worker: {
		name: workerName,
		...(domain && { domains: [domain] }),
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
