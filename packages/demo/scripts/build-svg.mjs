import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptsDir = dirname(fileURLToPath(import.meta.url));
const demoDir = resolve(scriptsDir, "..");
const repoRoot = resolve(demoDir, "../..");
const distDir = resolve(demoDir, "dist");
const [assetPrefix = "./", outputArg = ""] = process.argv.slice(2);

if (!assetPrefix.startsWith("./") || !assetPrefix.endsWith("/") || assetPrefix.includes("?") || assetPrefix.includes("#")) {
	throw new Error("Asset prefix must be a relative directory such as ./ or ./app/.");
}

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
	const rewritten = tag.replace(/\b(href|src)=(["'])(.*?)\2/gi, (_whole, attribute, quote, value) => {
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
	return rel.includes("stylesheet") || rel.includes("modulepreload");
});
const scripts = tags.filter((tag) => /^<script\\b/i.test(tag) && !!readAttribute(tag, "src"));
const moduleScripts = scripts.filter(
	(tag) => (readAttribute(tag, "type") ?? "").toLowerCase() === "module"
);
const classicScripts = scripts.filter(
	(tag) => (readAttribute(tag, "type") ?? "").toLowerCase() !== "module"
);

if (moduleScripts.length !== 1) {
	throw new Error("Vite output must contain exactly one external module entry script.");
}
if (!classicScripts.some((tag) => /scramjet\\.js(?:\\?|["'])/i.test(tag))) {
	throw new Error("Vite output did not contain the Scramjet runtime script.");
}
if (!classicScripts.some((tag) => /controller\\.api\\.js(?:\\?|["'])/i.test(tag))) {
	throw new Error("Vite output did not contain the controller API script.");
}

const linkMarkup = links.map(rewriteResourceTag).join("\\n        ");
const bootstrap = "<script><![CDATA[\\n            window.__MW_ASSET_BASE__ = " +
	JSON.stringify(assetPrefix) + ";\\n        ]]></script>";

// Chrome does not execute module scripts parsed directly from standalone SVG/XML
// documents. Insert the module script from a classic script after the classic
// Scramjet/controller scripts have loaded; dynamically inserted modules execute
// in standalone SVG documents and keep relative URLs based on this SVG's URL.
const moduleUrl = prefixAssetUrl(readAttribute(moduleScripts[0], "src"));
const moduleLoader = "<script><![CDATA[\\n" +
	"            (function () {\\n" +
	"                var entry = document.createElement('script');\\n" +
	"                entry.type = 'module';\\n" +
	"                entry.src = " + JSON.stringify(moduleUrl) + ";\\n" +
	"                entry.crossOrigin = 'anonymous';\\n" +
	"                entry.addEventListener('error', function () {\\n" +
	"                    var message = 'Could not load Minason Web module: ' + entry.src;\\n" +
	"                    console.error(message);\\n" +
	"                    window.dispatchEvent(new CustomEvent('mw-initial-error', { detail: message }));\\n" +
	"                }, { once: true });\\n" +
	"                document.head.appendChild(entry);\\n" +
	"            })();\\n" +
	"        ]]></script>";
const scriptMarkup = [
	bootstrap,
	...classicScripts.map((tag) => rewriteResourceTag(tag) + "</script>"),
	moduleLoader,
].join("\\n        ");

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
if (/<script\\b[^>]*type=["']module["'][^>]*src=/i.test(svg)) {
	throw new Error("Standalone SVG must dynamically insert its module entry for Chrome compatibility.");
}

const outputPath = outputArg ? resolve(repoRoot, outputArg) : resolve(distDir, "minason.online.svg");
await mkdir(dirname(outputPath), { recursive: true });
await writeFile(outputPath, svg, "utf8");
console.log("Generated " + outputPath + " with asset base " + assetPrefix);
