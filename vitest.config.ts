import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: {
		alias: {
			obsidian: new URL("./__tests__/setup.ts", import.meta.url).pathname,
		},
	},
	test: {
		environment: "jsdom",
		globals: false,
		setupFiles: ["./__tests__/setup.ts"],
	},
});
