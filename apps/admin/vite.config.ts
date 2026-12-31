import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
	base: "/admin/",
	plugins: [react()],
	build: {
		outDir: "dist",
		emptyOutDir: true,
		// Older targets rewrite light-dark() to follow only the system's theme, not the one a person chose.
		cssTarget: ["chrome123", "firefox120", "safari17.5"],
	},
});
