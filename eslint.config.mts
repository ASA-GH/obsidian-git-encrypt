import obsidianmd from "eslint-plugin-obsidianmd";
import globals from "globals";
import { defineConfig, globalIgnores } from "eslint/config";

const projectRoot = new URL(".", import.meta.url).pathname;

const obsidianConfigs = obsidianmd.configs?.recommended ?? [];

export default defineConfig(
	{
		languageOptions: {
			globals: {
				...globals.browser,
			},
			parserOptions: {
				projectService: {
					allowDefaultProject: [
						"eslint.config.mts",
						"manifest.json",
						"vitest.config.ts",
						"__tests__/repository.test.ts",
						"__tests__/setup.ts",
						"__tests__/systemService.test.ts",
						"__tests__/cryptoGitService.test.ts",
						"__tests__/helpers/gitHttpBackend.ts",
						"__tests__/systemServiceCrypto.test.ts",
						"__tests__/vaultFiles.test.ts",
						"__tests__/vaultHttpsSync.test.ts",
						"__tests__/validators.test.ts",
					],
					maximumDefaultProjectFileMatchCount_THIS_WILL_SLOW_DOWN_LINTING: 16,
				},
				tsconfigRootDir: projectRoot,
				extraFileExtensions: [".json"],
			},
		},
	},
	...(obsidianConfigs as unknown as Record<string, unknown>[]),
	{
		plugins: {
			obsidianmd: obsidianmd,
		},
		rules: {
			"obsidianmd/ui/sentence-case": [
				"warn",
				{
					ignoreWords: [".git-encrypted"],
				},
			],
		},
	},
	{
		files: ["__tests__/**/*.ts"],
		languageOptions: {
			globals: {
				...globals.node,
			},
		},
		rules: {
			"@typescript-eslint/unbound-method": "off",
			"@typescript-eslint/no-unsafe-assignment": "off",
			"@typescript-eslint/no-unsafe-call": "off",
			"@typescript-eslint/no-unsafe-member-access": "off",
			"@typescript-eslint/no-unsafe-argument": "off",
			"obsidianmd/no-nodejs-modules": "off",
			"obsidianmd/no-global-this": "off",
			"obsidianmd/hardcoded-config-path": "off",
		},
	},
	globalIgnores([
		"node_modules",
		"dist",
		"esbuild.config.mjs",
		"eslint.config.mts",
		"version-bump.mjs",
		"versions.json",
		"main.js",
	]),
);
