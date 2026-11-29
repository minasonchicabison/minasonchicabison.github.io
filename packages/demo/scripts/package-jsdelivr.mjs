import { cp, copyFile, mkdir, readdir, rm, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const demoDir = resolve(scriptsDir, "..");
const repoRoot = resolve(demoDir, "../..");
const distDir = resolve(demoDir, "dist");
const appDir = resolve(repoRoot, "app");

await rm(appDir, { recursive: true, force: true });
await mkdir(appDir, { recursive: true });

const excluded = new Set(["index.html", "sw.js", "minason.online.svg"]);
for (const entry of await readdir(distDir, { withFileTypes: true })) {
	if (excluded.has(entry.name)) continue;
	await cp(join(distDir, entry.name), join(appDir, entry.name), { recursive: true, force: true });
}

await copyFile(join(distDir, "sw.js"), join(repoRoot, "sw.js"));

for (const required of [
	"controller/controller.sw.js",
	"controller/controller.api.js",
	"controller/controller.inject.js",
	"scramjet/scramjet.js",
	"scramjet/scramjet.wasm",
	"classic/minason-classic.js",
]) {
	try {
		await stat(join(appDir, required));
	} catch {
		throw new Error("Missing required jsDelivr asset: app/" + required);
	}
}

const wasm = await stat(join(appDir, "scramjet/scramjet.wasm"));
const maxWasmBytes = 20 * 1024 * 1024;
if (wasm.size > maxWasmBytes) {
	throw new Error("Scramjet WASM is " + wasm.size + " bytes, above the 20 MiB jsDelivr bundle guard.");
}

const build = spawnSync(process.execPath, [
	join(scriptsDir, "build-svg.mjs"),
	"./app/",
	"minason.online.svg",
], { cwd: repoRoot, stdio: "inherit" });
if (build.error) throw build.error;
if (build.status !== 0) throw new Error("Failed to generate the root jsDelivr SVG.");

console.log("Packaged jsDelivr files: app/, sw.js, minason.online.svg");
