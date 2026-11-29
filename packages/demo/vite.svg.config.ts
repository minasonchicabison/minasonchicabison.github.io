import { execSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const demoDir = dirname(fileURLToPath(import.meta.url));
const buildId =
	process.env.GITHUB_SHA?.slice(0, 12) ||
	(() => {
		try {
			return execSync("git rev-parse --short HEAD", { encoding: "utf-8" }).trim();
		} catch {
			return "local";
		}
	})();

// A standalone SVG is an XML document. Chrome does not execute ES module
// scripts in XML documents, so this build deliberately emits one classic IIFE.
export default defineConfig({
	base: "./",
	define: {
		__MW_BUILD_ID__: JSON.stringify(buildId),
	},
	build: {
		target: "es2022",
		outDir: resolve(demoDir, "dist-classic"),
		emptyOutDir: true,
		copyPublicDir: false,
		cssCodeSplit: false,
		lib: {
			entry: resolve(demoDir, "src/index.tsx"),
			name: "MinasonWeb",
			formats: ["iife"],
			fileName: () => "minason-classic.js",
		},
		rollupOptions: {
			output: {
				inlineDynamicImports: true,
			},
		},
	},
});
