import { cp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const demoDir = resolve(scriptsDir, "..");
const repoRoot = resolve(demoDir, "../..");
const distDir = resolve(demoDir, "dist");
const classicDir = resolve(demoDir, "dist-classic");
const [assetPrefix = "./", outputArg = ""] = process.argv.slice(2);

if (!assetPrefix.startsWith("./") || !assetPrefix.endsWith("/") || assetPrefix.includes("?") || assetPrefix.includes("#")) {
	throw new Error("Asset prefix must be a relative directory such as ./ or ./app/.");
}

// Keep the complete IIFE output (including any CSS and emitted assets) together.
const classicOutputDir = resolve(distDir, "classic");
await rm(classicOutputDir, { recursive: true, force: true });
await cp(classicDir, classicOutputDir, { recursive: true, force: true });

const html = await readFile(resolve(distDir, "index.html"), "utf8");
let svg = await readFile(resolve(demoDir, "public/minason.online.svg"), "utf8");

function readAttribute(tag, name) {
	const attributes = [...tag.matchAll(/([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)];
	const attribute = attributes.find((match) => match[1].toLowerCase() === name.toLowerCase());
	return attribute?.[2] ?? attribute?.[3] ?? null;
}

function prefixAssetUrl(value) {
	if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(value)) return value;
	const parsed = new URL(value, "https://minason-build.invalid/");
	if (parsed.origin !== "https://minason-build.invalid") return value;
	const pathname = parsed.pathname.replace(/^\/+/, "");
	return assetPrefix + pathname + parsed.search + parsed.hash;
}

function rewriteResourceTag(tag) {
	const rewritten = tag.replace(/\b(href|src)=("|')(.*?)\2/gi, (_whole, attribute, quote, value) => {
		const next = prefixAssetUrl(value);
		const escaped = next.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
		return attribute + "=" + quote + escaped + quote;
	});
	// HTML permits valueless boolean attributes; XML requires an explicit value.
	const xmlSafe = rewritten.replace(/\s(crossorigin|async|defer|nomodule)(?=\s|\/?>)/gi, ' $1=""');
	if (/^<link\b/i.test(xmlSafe) && !/\/\s*>$/.test(xmlSafe)) {
		return xmlSafe.replace(/\s*>$/, " />");
	}
	return xmlSafe;
}

const tags = html.match(/<(?:link|script)\b[^>]*>/gi) ?? [];
const links = tags.filter((tag) => {
	if (!/^<link\b/i.test(tag)) return false;
	const rel = (readAttribute(tag, "rel") ?? "").toLowerCase().split(/\s+/);
	// Modulepreloads belong to the HTML/ES-module build, not the classic bundle.
	return rel.includes("stylesheet");
});
const scripts = tags.filter((tag) => /^<script\b/i.test(tag) && !!readAttribute(tag, "src"));
const moduleScripts = scripts.filter(
	(tag) => (readAttribute(tag, "type") ?? "").toLowerCase() === "module"
);
const classicScripts = scripts.filter(
	(tag) => (readAttribute(tag, "type") ?? "").toLowerCase() !== "module"
);

if (moduleScripts.length !== 1) {
	throw new Error("Vite HTML output must contain exactly one module entry script.");
}
if (!classicScripts.some((tag) => /scramjet\.js(?:\?|["'])/i.test(tag))) {
	throw new Error("Vite output did not contain the Scramjet runtime script.");
}
if (!classicScripts.some((tag) => /controller\.api\.js(?:\?|["'])/i.test(tag))) {
	throw new Error("Vite output did not contain the controller API script.");
}

const classicBundle = resolve(classicOutputDir, "minason-classic.js");
const classicFiles = await readdir(classicOutputDir);
if (!classicFiles.includes("minason-classic.js")) {
	throw new Error("Classic SVG build did not emit minason-classic.js.");
}
const classicStyles = classicFiles
	.filter((name) => name.endsWith(".css"))
	.map((name) => '<link rel="stylesheet" href="' + prefixAssetUrl("classic/" + name) + '" />');

const linkMarkup = [
	...links.map(rewriteResourceTag),
	...classicStyles,
].join("\n        ");
const bootstrap = "<script><![CDATA[\n            window.__MW_ASSET_BASE__ = " +
	JSON.stringify(assetPrefix) + ";\n        ]]></script>";
const classicEntryTag = rewriteResourceTag(
	'<script src="classic/minason-classic.js"></script>'
);
const scriptMarkup = [
	bootstrap,
	...classicScripts.map((tag) => rewriteResourceTag(tag) + "</script>"),
	classicEntryTag,
].join("\n        ");

if (!svg.includes("<!--__MW_LINK_TAGS__-->") ||
	!svg.includes("<!--__MW_ASSET_BOOTSTRAP__-->") ||
	!svg.includes("<!--__MW_SCRIPT_TAGS__-->")) {
	throw new Error("SVG template is missing generated-resource placeholders.");
}

svg = svg
	.replace("<!--__MW_LINK_TAGS__-->", linkMarkup)
	.replace("<!--__MW_ASSET_BOOTSTRAP__-->\n        <!--__MW_SCRIPT_TAGS__-->", scriptMarkup);

if (/<!--__MW_[A-Z_]+__-->/.test(svg)) throw new Error("SVG contains an unresolved build placeholder.");
if (/<iframe\b[^>]*src=["'][^"']*minason\.online/i.test(svg)) {
	throw new Error("SVG must not iframe the live Minason website.");
}
if (/<script\b[^>]*type=["']module["'][^>]*>/i.test(svg) || /rel=["']modulepreload["']/i.test(svg)) {
	throw new Error("Standalone SVG must contain only classic scripts, not ES modules.");
}
const expectedClassicBundleUrl = assetPrefix + "classic/minason-classic.js";
if (!svg.includes('src="' + expectedClassicBundleUrl + '"')) {
	throw new Error("Standalone SVG is missing the classic application bundle at " + expectedClassicBundleUrl);
}

const outputPath = outputArg ? resolve(repoRoot, outputArg) : resolve(distDir, "minason.online.svg");
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, svg, "utf8");
console.log("Generated " + outputPath + " with classic app bundle and asset base " + assetPrefix);
