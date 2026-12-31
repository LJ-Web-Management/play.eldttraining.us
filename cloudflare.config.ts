import { bindings, defineConfig, triggers } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
	worker: {
		name: "play-eldttraining-us",
		compatibilityDate: "2026-12-17",
		entrypoint,
		domains: ["play.eldttraining.us"],
		assets: { runWorkerFirst: ["/api/*"] },
		// 08:05 UTC is just after midnight Pacific, when yesterday's yard is over across the US
		triggers: [triggers.scheduled({ schedule: "5 8 * * *" })],
		observability: {
			enabled: true,
			logs: { enabled: true },
			traces: { enabled: true, headSamplingRate: 0.05 },
			issues: { enabled: true },
		},
		env: {
			DB: bindings.d1({ name: "backhaul", id: "7d28d20b-0dfe-4bfd-8273-1e2713c96562" }),
		},
	},
});
