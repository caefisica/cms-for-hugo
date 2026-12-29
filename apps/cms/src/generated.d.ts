declare module "*/cloudflare/dist/catalog.js" {
	export const catalog: { commit: string; data: string } | null;
}

declare module "*.wasm" {
	const module: WebAssembly.Module;
	export default module;
}
