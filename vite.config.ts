import workersLint from "@cloudflare/oxlint-config/vite-plus";
import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig({
	plugins: [cloudflare()],
	fmt: { useTabs: true, ignorePatterns: ["public/index.html"] },
	lint: {
		extends: [workersLint],
		env: workersLint.env,
		ignorePatterns: [...(workersLint.ignorePatterns ?? []), "public/**", "tools/**"],
		options: { typeAware: true, typeCheck: true },
		overrides: [
			{
				// `import * as entrypoint` lets defineConfig infer the Worker's types.
				// cf only reads the entrypoint's path and doesn't load the module.
				files: ["cloudflare.config.ts"],
				rules: { "import/no-namespace": "off" },
			},
			{
				// Request bodies and stored replays are checked by hand in checkRun and readBody.
				files: ["src/**", "test/**"],
				rules: {
					"typescript/no-unsafe-type-assertion": "off",
					"typescript/no-unsafe-assignment": "off",
					"quality/no-unsafe-dictionary-type": "off",
				},
			},
			{
				// Workers Logs captures console output from the Worker.
				files: ["src/**"],
				rules: {
					"no-console": ["error", { allow: ["log", "warn", "error"] }],
				},
			},
		],
	},
});
