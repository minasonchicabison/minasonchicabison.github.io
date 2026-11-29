import { css, type Component, createState } from "dreamland/core";
import {
	CatchEscapedLinksPlugin,
	UrlWatcherPlugin,
} from "@mercuryworkshop/scramjet-utils";
import { cachePlugin, controller, getTransport } from "..";
import homepage from "./homepage.html?raw";
import type { Frame } from "@mercuryworkshop/scramjet-controller";
import { demoSettingsStore, MINASON_WISP_URL } from "../store";
import {
	connectWisp,
	getActiveWispUrl,
	getWispStatus,
	getWispTransportUrl,
} from "../wisp-status";

/* ---------- tiny storage helper ---------- */
const ls = {
	get: (k: string, d: string) => {
		try {
			return localStorage.getItem(k) ?? d;
		} catch {
			return d;
		}
	},
	set: (k: string, v: string) => {
		try {
			localStorage.setItem(k, v);
		} catch {}
	},
};

/* ---------- state mirrored from the active tab (the omnibox reads this) ---------- */
export const browserState = createState({
	url: "", // empty on purpose: no preset text in the address bar
	title: "New tab",
	frame: null! as Frame,
});

/* ---------- search ---------- */
const ENGINES: Record<string, { n: string; u: string }> = {
	duckduckgo: { n: "DuckDuckGo", u: "https://duckduckgo.com/?q=" },
	brave: { n: "Brave", u: "https://search.brave.com/search?q=" },
	google: { n: "Google", u: "https://www.google.com/search?q=" },
};
const engine = () => {
	const k = ls.get("mw-engine", "duckduckgo");
	return ENGINES[k] ? k : "duckduckgo";
};

/** Anything that looks like an address is opened; everything else is searched. */
export function toUrl(input: string): string {
	const q = input.trim();
	if (!q) return "";
	if (/^[a-z][a-z0-9+.-]*:\/\//i.test(q)) return q;
	if (
		!/\s/.test(q) &&
		(/^localhost(:\d+)?(\/.*)?$/i.test(q) ||
			/^[^\s/]+\.[a-z]{2,}(:\d+)?(\/.*)?$/i.test(q))
	)
		return "https://" + q;
	return ENGINES[engine()].u + encodeURIComponent(q);
}

/* ---------- tab names ---------- */
// hostname -> custom tab name. Add more here.
const TAB_NAMES: Record<string, string> = {
	"cdn.jsdelivr.net": "jsDelivr CDN",
	"jsdelivr.com": "jsDelivr",
	"www.jsdelivr.com": "jsDelivr",
};

export function tabTitleFor(url: string, rawTitle?: string): string {
	if (!url || url.startsWith("data:")) return "New tab";
	try {
		const host = new URL(url).hostname;
		return TAB_NAMES[host] ?? (rawTitle || host.replace(/^www\./, ""));
	} catch {
		return rawTitle || "New tab";
	}
}


function isFaviconImage(value: string): boolean {
	return /^https?:\/\//i.test(value) || /^data:image\//i.test(value);
}

function isFaviconImage(value: string): boolean {
	return /^https?:\/\//i.test(value) || /^data:image\//i.test(value);
}

const DEFAULT_TAB_TITLE = "Minason Web";
const TAB_LABEL_KEY = "mw-tab-label";

function applyTabIdentity() {
	const label = ls.get(TAB_LABEL_KEY, "").trim().slice(0, 48);
	document.title = label ? DEFAULT_TAB_TITLE + " — " + label : DEFAULT_TAB_TITLE;
	const faviconLink = document.getElementById("mw-app-favicon") as HTMLLinkElement | null;
	if (faviconLink) {
		faviconLink.href =
			document.contentType === "image/svg+xml" ? "./app/icon.png" : "./icon.png";
	}
}

function applyTabAppearance(tab: Tab) {
	tab.title = tabTitleFor(tab.url);
	tab.icon = "🌐";
}

/* ---------- bookmarks ---------- */
type Bm = { t: string; u: string };
const loadBm = (): Bm[] => {
	try {
		return JSON.parse(ls.get("mw-bookmarks", "[]"));
	} catch {
		return [];
	}
};
const saveBm = (l: Bm[]) => {
	ls.set("mw-bookmarks", JSON.stringify(l));
	pushAll();
};
function addBookmark(input: string) {
	const u = toUrl(input);
	if (!u) return;
	const l = loadBm();
	if (l.some((b) => b.u === u)) return;
	saveBm([...l, { t: tabTitleFor(u), u }]);
}


/* ---------- live data for the Dynamic Island ---------- */
// Battery state and IP-based weather are read in the browser shell, then
// forwarded to the homepage iframe because it is hosted from a data: URL.
const svc = {
	bat: null as null | { level: number; charging: boolean },
	wx: null as null | { temp: number; code: number; day: boolean; city: string },
	activeUsers: null as number | null,
	islandLoadingSeen: (() => { try { return sessionStorage.getItem("mw-island-loading-seen") === "1"; } catch { return false; } })(),
	started: false,
};
let refreshWeatherNow: (() => void) | null = null;

// Create a free Simple Presence app at https://simple-presence.erickr.dev/dashboard
// and put its public, read-only app key here. This key is safe to expose in browser code.
const SIMPLE_PRESENCE_APP_KEY = "gETrNnD1k1FdEX3A_YGAcFHyuVxPPBPS";
let presenceSdkPromise: Promise<any> | null = null;
let presenceClient: { getCount(): number; destroy(): void } | null = null;

function loadPresenceSdk(): Promise<any> {
	const existing = (window as any).SimplePresence;
	if (existing?.SimplePresence) return Promise.resolve(existing);
	if (presenceSdkPromise) return presenceSdkPromise;

	presenceSdkPromise = new Promise((resolve, reject) => {
		const script = document.createElement("script");
		script.src = "https://unpkg.com/@simple-presence/core@0.3.3";
		script.async = true;
		script.crossOrigin = "anonymous";
		script.onload = () => {
			const sdk = (window as any).SimplePresence;
			if (sdk?.SimplePresence) resolve(sdk);
			else reject(new Error("Simple Presence classic script did not expose its API"));
		};
		script.onerror = () => reject(new Error("Simple Presence script could not be loaded"));
		document.head.appendChild(script);
	}).catch((error) => {
		presenceSdkPromise = null;
		throw error;
	});

	return presenceSdkPromise;
}

async function startPresence() {
	if (presenceClient) return;
	if (!SIMPLE_PRESENCE_APP_KEY || SIMPLE_PRESENCE_APP_KEY === "YOUR_SIMPLE_PRESENCE_APP_KEY") {
		console.info("Minason Web: add the Simple Presence app key to enable the live active-users count.");
		return;
	}

	try {
		const sdk = await loadPresenceSdk();
		const Client = sdk.SimplePresence;
		presenceClient = new Client({
			tag: "minason-web",
			appKey: SIMPLE_PRESENCE_APP_KEY,
			onCountChange: (count: number) => {
				if (!Number.isFinite(count)) return;
				svc.activeUsers = Math.max(0, Math.floor(count));
				pushAll();
			},
		});
		const initialCount = presenceClient.getCount();
		if (Number.isFinite(initialCount)) {
			svc.activeUsers = Math.max(0, Math.floor(initialCount));
			pushAll();
		}
	} catch (error) {
		console.warn("Minason Web: live active-users count is unavailable.", error);
	}
}

window.addEventListener("pagehide", () => {
	presenceClient?.destroy();
	presenceClient = null;
}, { once: true });

function startServices() {
	if (svc.started) return;
	svc.started = true;
	void startPresence();

	try {
		const getBattery = (navigator as any).getBattery;
		if (typeof getBattery === "function") {
			void getBattery.call(navigator).then((battery: any) => {
				const update = () => {
					svc.bat = {
						level: Math.max(0, Math.min(100, Math.round(Number(battery.level) * 100))),
						charging: !!battery.charging,
					};
					pushAll();
				};
				update();
				battery.addEventListener("levelchange", update);
				battery.addEventListener("chargingchange", update);
			}).catch(() => {});
		}
	} catch {}

	let lastWeatherLoaded = 0;
	const loadWeather = async (force = false) => {
		const now = Date.now();
		if (now - lastWeatherLoaded < (force ? 60_000 : 15 * 60_000)) return;
		lastWeatherLoaded = now;
		try {
			const locationResponse = await fetch("https://ipapi.co/json/", { cache: "no-store" });
			if (!locationResponse.ok) throw new Error("Weather location lookup failed");
			const place = await locationResponse.json();
			const latitude = Number(place.latitude);
			const longitude = Number(place.longitude);
			if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
				throw new Error("Weather location was unavailable");
			}
			const unit = /^en-US/i.test(navigator.language) ? "fahrenheit" : "celsius";
			const weatherResponse = await fetch(
				"https://api.open-meteo.com/v1/forecast?latitude=" +
					encodeURIComponent(String(latitude)) +
					"&longitude=" +
					encodeURIComponent(String(longitude)) +
					"&current=temperature_2m,weather_code,is_day&temperature_unit=" +
					unit,
				{ cache: "no-store" }
			);
			if (!weatherResponse.ok) throw new Error("Weather lookup failed");
			const result = await weatherResponse.json();
			const current = result?.current;
			if (!current || !Number.isFinite(Number(current.temperature_2m))) {
				throw new Error("Weather response was incomplete");
			}
			svc.wx = {
				temp: Math.round(Number(current.temperature_2m)),
				code: Number(current.weather_code) || 0,
				day: !!current.is_day,
				city: typeof place.city === "string" ? place.city : "",
			};
			pushAll();
		} catch {
			// Leave the last good reading in place, if one exists.
		}
	};
	refreshWeatherNow = () => { void loadWeather(true); };
	void loadWeather();
	window.setInterval(() => { void loadWeather(); }, 15 * 60_000);
}

// EDIT THESE STRINGS to change the rotating greeting under the Minason Web heading.
const WELCOME_MESSAGES = [
	"RIP farhan",
	"powered by the big fish",
	"if anything breaks it has to be your fault",
	"if you open 67 tabs and ask why it doesn't work i can't help you",
	"does the search history save",
	"anything but work",
	"do your work",
	"better than abstract",
	"let's get these grades up",
	"tip: you can open the dynamic island",
	"tip: if the browser ever stops working click the dot on the url",
	"hi hello",
	"welcome",
	"RIP minason games"
	
];

function escapeHtml(value: string): string {
	const entities: Record<string, string> = {
		"&": "&amp;",
		"<": "&lt;",
		">": "&gt;",
		'"': "&quot;",
		"'": "&#39;",
	};
	return value.replace(/[&<>"']/g, (char) => entities[char] ?? char);
}

const themeVars = (): Record<string, string> =>
	(window as any).mwTheme?.vars() ?? {};

const buildHomeSrc = () => {
	const vars = Object.entries(themeVars())
		.map(([k, v]) => `${k}:${v}`)
		.join(";");
	const message = WELCOME_MESSAGES[Math.floor(Math.random() * WELCOME_MESSAGES.length)];
	const html = homepage
		.replace("/*VARS*/", `:root{${vars}}`)
		.replace("/*WELCOME_MESSAGE*/", escapeHtml(message))
		.replace("/*ISLAND_LOADING_SEEN*/", svc.islandLoadingSeen ? "true" : "false");
	let bin = "";
	new TextEncoder().encode(html).forEach((c) => (bin += String.fromCharCode(c)));
	return `data:text/html;charset=utf-8;base64,${btoa(bin)}`;
};

/* ---------- tabs ---------- */
type Tab = {
	id: number;
	url: string;
	title: string;
	icon: string;
	iframe: HTMLIFrameElement;
	frame: Frame;
};
const tabs: Tab[] = [];
let activeId = 0;
let nextId = 1;
let host: HTMLElement | null = null;
let inited = false;
let initialReadySignaled = false;
let pendingInitialGoto: string | null = null;
const activeTab = () => tabs.find((t) => t.id === activeId);

function pushTo(t: Tab) {
	t.iframe.contentWindow?.postMessage(
		{ type: "mw-state", vars: themeVars(), bm: loadBm(), bat: svc.bat, wx: svc.wx, activeUsers: svc.activeUsers, islandLoadingSeen: svc.islandLoadingSeen },
		"*"
	);
}
function pushAll() {
	tabs.forEach(pushTo);
}

function renderStrip() {
	const el = document.getElementById("mw-tabs");
	if (!el) return;
	el.innerHTML = "";
	tabs.forEach((t) => {
		const d = document.createElement("div");
		d.className = "mwt" + (t.id === activeId ? " on" : "");
		d.innerHTML =
			'<span class="mwt-icon"></span><span class="mwt-title"></span><button type="button" class="mwt-x" aria-label="Close tab">\u00d7</button>';
		const icon = d.querySelector<HTMLElement>(".mwt-icon")!;
		if (isFaviconImage(t.icon)) {
			const image = document.createElement("img");
			image.src = t.icon;
			image.alt = "";
			image.referrerPolicy = "no-referrer";
			image.onerror = () => { icon.textContent = "🌐"; };
			icon.appendChild(image);
		} else {
			icon.textContent = t.icon || "🌐";
		}
		d.querySelector(".mwt-title")!.textContent = t.title;
		d.onclick = () => select(t.id);
		(d.querySelector(".mwt-x") as HTMLElement).onclick = (e) => {
			e.stopPropagation();
			closeTab(t.id);
		};
		el.appendChild(d);
	});
	const add = document.createElement("button");
	add.type = "button";
	add.className = "mwt-add";
	add.title = "New tab";
	add.setAttribute("aria-label", "New tab");
	add.textContent = "+";
	add.onclick = () => newTab();
	el.appendChild(add);
}

function sync() {
	const t = activeTab();
	browserState.url = t?.url ?? "";
	browserState.title = t?.title ?? "New tab";
	browserState.frame = t?.frame as Frame;
	applyTabIdentity();
	renderStrip();
}

function select(id: number) {
	activeId = id;
	tabs.forEach((t) => t.iframe.classList.toggle("on", t.id === id));
	sync();
}

function newTab() {
	if (!host) return;
	const iframe = document.createElement("iframe");
	// GeForce NOW queue ads use autoplay video. Delegate media permissions to
	// proxied pages so the browser shell does not suppress ad playback.
	iframe.allow = "autoplay *; encrypted-media *; fullscreen *; picture-in-picture *";
	iframe.allowFullscreen = true;
	iframe.className = "mw-frame";
	host.appendChild(iframe);
	const t = { id: nextId++, url: "", title: "New tab", icon: "🌐", iframe } as Tab;
	applyTabAppearance(t);
	const urlWatcher = new UrlWatcherPlugin((url) => {
		t.url = url.startsWith("data:") ? "" : url;
		applyTabAppearance(t);
		t.id === activeId ? sync() : renderStrip();
	});
	const catchEscapedLinks = new CatchEscapedLinksPlugin((url) => {
		const destination = new URL(location.href);
		destination.search = "";
		destination.hash = "";
		destination.searchParams.set("goto", url.href);
		return destination;
	});
	t.frame = controller.createFrame(iframe, {
		plugins: [cachePlugin, urlWatcher, catchEscapedLinks],
	});
	iframe.addEventListener("load", () => pushTo(t));
	iframe.src = buildHomeSrc();
	tabs.push(t);
	select(t.id);
}

function closeTab(id: number) {
	const i = tabs.findIndex((t) => t.id === id);
	if (i < 0) return;
	tabs[i].iframe.remove();
	tabs.splice(i, 1);
	if (!tabs.length) newTab();
	else if (id === activeId) select(tabs[Math.max(0, i - 1)].id);
	else renderStrip();
}

export function go(input: string) {
	const t = activeTab();
	const u = toUrl(input);
	if (!t || !u) return;
	t.url = u;
	t.title = tabTitleFor(u);
	t.frame.go(u);
	sync();
}

/** Omnibox home button. */
export const home = {
	go: () => {
		const t = activeTab();
		if (!t) return;
		t.url = "";
		t.title = "New tab";
		t.iframe.src = buildHomeSrc();
		sync();
	},
};

function onMessage(e: MessageEvent) {
	const t = tabs.find((x) => x.iframe.contentWindow === e.source);
	if (!t) return;
	const d = e.data;
	if (d?.type === "mw-ready") {
		pushTo(t);
		if (!initialReadySignaled && t.id === tabs[0]?.id) {
			initialReadySignaled = true;
			window.dispatchEvent(new Event("mw-initial-ready"));
			const firstUrl = pendingInitialGoto;
			pendingInitialGoto = null;
			if (firstUrl) go(firstUrl);
		}
	} else if (d?.type === "mw-island-loading-seen") {
		svc.islandLoadingSeen = true;
		try { sessionStorage.setItem("mw-island-loading-seen", "1"); } catch {}
		pushAll();
	} else if (d?.type === "mw-refresh-live") refreshWeatherNow?.();
	else if (d?.type === "mw-go") {
		if (t.id !== activeId) select(t.id);
		go(d.q);
	} else if (d?.type === "mw-add-bm") {
		const u = prompt("Add a bookmark - enter an address:");
		if (u) addBookmark(u);
	} else if (d?.type === "mw-rm-bm") {
		const l = loadBm();
		l.splice(d.i, 1);
		saveBm(l);
	}
}

function initTabs(el: HTMLElement) {
	if (inited) return;
	inited = true;
	host = el;
	window.addEventListener("message", onMessage);
	window.addEventListener("mw-theme", pushAll);
	startServices();
	newTab();
	const goto = new URL(location.href).searchParams.get("goto");
	if (goto) {
		// Let the homepage announce readiness before replacing its iframe
		// document with the requested destination.
		pendingInitialGoto = goto;
		history.replaceState(null, "", location.href.split("?")[0]);
	}
	window.setTimeout(() => {
		if (initialReadySignaled) return;
		window.dispatchEvent(new CustomEvent("mw-initial-error", {
			detail: "Your homepage did not finish initializing. Reload to try again.",
		}));
	}, 20000);
}


/* ---------- browser settings ---------- */
const SETTINGS_CSS = `
.mws-backdrop{position:fixed;inset:0;z-index:2147482998;background:rgba(2,3,10,.78);backdrop-filter:blur(4px) saturate(115%);-webkit-backdrop-filter:blur(4px) saturate(115%);animation:mws-fade .18s ease}
.mws{position:fixed;top:88px;right:12px;z-index:2147483000;width:min(360px,calc(100vw - 24px));max-height:calc(100dvh - 104px);overflow:auto;padding:18px;border-radius:26px;border:1px solid rgba(255,255,255,.19);background:#171827;backdrop-filter:blur(38px) saturate(180%);-webkit-backdrop-filter:blur(38px) saturate(180%);box-shadow:inset 0 1px 0 rgba(255,255,255,.18),0 30px 90px rgba(0,0,0,.78),0 0 38px color-mix(in srgb,var(--mw-accent,#8f7cff) 14%,transparent);color:#f5f5ff;font:500 13px "Manrope Variable",Manrope,system-ui,sans-serif;transform-origin:top right;animation:mws-in .34s cubic-bezier(.2,1.25,.35,1)}
@keyframes mws-fade{from{opacity:0}to{opacity:1}}
@keyframes mws-in{from{transform:translateY(-10px) scale(.96);opacity:0;filter:blur(8px)}to{transform:translateY(0) scale(1);opacity:1;filter:none}}
.mws-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:15px}
.mws-head strong{font-size:15px;font-weight:800;letter-spacing:-.025em}
.mws-close{width:29px;height:29px;display:grid;place-items:center;border-radius:50%;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.09);color:#fff;font-size:17px;cursor:pointer}
.mws h3{margin:0 0 10px;font-size:10px;font-weight:800;color:#bbbcd2;letter-spacing:.13em;text-transform:uppercase}
.mws section+section{margin-top:17px;padding-top:15px;border-top:1px solid rgba(255,255,255,.11)}
.mws .g{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.mws button{display:flex;align-items:center;gap:9px;padding:9px 11px;border-radius:14px;border:1px solid rgba(255,255,255,.13);background:#25263a;color:inherit;font:600 12px system-ui,sans-serif;cursor:pointer;text-align:left;transition:transform .22s,background .22s,border-color .22s}
.mws button:hover{background:rgba(255,255,255,.14);transform:translateY(-1px)}
.mws button.on{border-color:var(--mw-accent);background:color-mix(in srgb,var(--mw-accent) 17%,rgba(255,255,255,.08));box-shadow:0 0 0 2px color-mix(in srgb,var(--mw-accent) 24%,transparent)}
.mws .d{width:22px;height:22px;border-radius:50%;flex:none;border:1px solid rgba(255,255,255,.22);box-shadow:inset 0 1px 1px rgba(255,255,255,.45),0 2px 8px rgba(0,0,0,.4)}
.mws .row{display:grid;grid-template-columns:repeat(3,1fr);gap:7px}
.mws .row button{justify-content:center;text-align:center}
.mws .mws-tab-form{display:grid;grid-template-columns:minmax(0,1fr);gap:9px}
.mws .mws-tab-form label{display:flex;flex-direction:column;gap:6px;color:#b8b8ce;font-size:11px;font-weight:700;grid-column:1/-1;min-width:0}
.mws input{box-sizing:border-box;width:100%;height:37px;min-width:0;padding:0 10px;border:1px solid rgba(255,255,255,.15);border-radius:11px;background:rgba(4,5,13,.72);color:#fff;font:600 13px system-ui,sans-serif;outline:0}
.mws input:focus{border-color:var(--mw-accent);box-shadow:0 0 0 3px color-mix(in srgb,var(--mw-accent) 25%,transparent)}
.mws .mws-tab-form button{grid-column:1/-1;justify-content:center;background:color-mix(in srgb,var(--mw-accent) 24%,rgba(255,255,255,.08));border-color:color-mix(in srgb,var(--mw-accent) 55%,transparent);padding:10px}
.mws .mws-tab-actions{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}
.mws .mws-tab-actions button{justify-content:center;text-align:center}
.mws .mws-tab-actions button[data-tab-save]{background:color-mix(in srgb,var(--mw-accent) 24%,rgba(255,255,255,.08));border-color:color-mix(in srgb,var(--mw-accent) 55%,transparent)}
.mws .mws-saved{min-height:14px;margin-top:8px;color:#8ee6a3;font-size:10.5px;line-height:1.4}
.mws .mws-hint{margin-top:8px;color:#a8a8c0;font-size:10.5px;line-height:1.5}
.mws .foot{margin-top:15px;padding-top:12px;border-top:1px solid rgba(255,255,255,.1);font-size:10.5px;line-height:1.55;color:#a9aac0}
.mws .saved{min-height:14px;margin-top:7px;color:#8ee6a3;font-size:10.5px}
@media(max-width:720px){.mws{top:82px;right:8px;width:calc(100vw - 16px);max-height:calc(100dvh - 94px);padding:15px;border-radius:21px}}
@media(max-height:620px){.mws{top:76px;max-height:calc(100dvh - 86px);padding:13px}.mws section+section{margin-top:12px;padding-top:11px}}
@media(prefers-reduced-motion:reduce){.mws,.mws-backdrop,.mws *{animation:none!important;transition:none!important}}
`;

let pop: HTMLDivElement | null = null;
let settingsBackdrop: HTMLDivElement | null = null;
function closeSettings() {
	pop?.remove();
	pop = null;
	settingsBackdrop?.remove();
	settingsBackdrop = null;
	document.removeEventListener("keydown", onSettingsKeydown);
}
function onSettingsKeydown(event: KeyboardEvent) {
	if (event.key === "Escape") closeSettings();
}
function toggleSettings(ev?: Event) {
	ev?.stopPropagation();
	if (pop) return closeSettings();
	closeWispPanel();
	if (!document.getElementById("mws-css")) {
		const style = document.createElement("style");
		style.id = "mws-css";
		style.textContent = SETTINGS_CSS;
		document.head.appendChild(style);
	}

	const T = (window as any).mwTheme;
	const backdrop = document.createElement("div");
	backdrop.className = "mws-backdrop";
	backdrop.setAttribute("aria-hidden", "true");
	backdrop.style.cssText = "position:fixed;inset:0;z-index:2147482998;background:rgba(0,0,0,.78);";
	backdrop.addEventListener("click", closeSettings);

	const el = document.createElement("div");
	el.className = "mws";
	el.setAttribute("role", "dialog");
	el.setAttribute("aria-label", "Browser settings");
	el.style.cssText = "position:fixed;top:82px;right:12px;z-index:2147483000;width:min(380px,calc(100vw - 24px));max-height:calc(100dvh - 98px);overflow:auto;box-sizing:border-box;padding:18px;border:1px solid rgba(255,255,255,.2);border-radius:22px;background:#171827;color:#f5f5ff;font:500 13px system-ui,sans-serif;box-shadow:0 24px 72px rgba(0,0,0,.7);";
	el.innerHTML =
		`<div class="mws-head"><strong>Browser settings</strong><button type="button" class="mws-close" aria-label="Close settings">×</button></div>` +
		`<section><h3>Colorway</h3><div class="g">` +
		Object.keys(T?.presets ?? {})
			.map((id) =>
				`<button type="button" data-theme="${id}"><span class="d" style="background:linear-gradient(135deg,${T.presets[id].g1},${T.presets[id].g2})"></span>${T.presets[id].n}</button>`
			).join("") +
		`</div></section><section><h3>Search engine</h3><div class="row">` +
		Object.keys(ENGINES)
			.map((key) => `<button type="button" data-engine="${key}">${ENGINES[key].n}</button>`)
			.join("") +
		`</div></section>
		<section>
			<h3>Tab label</h3>
			<div class="mws-tab-form">
				<label>Label<input id="mws-tab-label" type="text" maxlength="48" autocomplete="off" placeholder="e.g. Personal"></label>
			</div>
			<div class="mws-tab-actions"><button type="button" data-tab-save>Save label</button><button type="button" data-tab-reset>Reset</button></div>
			<div class="mws-saved" role="status" aria-live="polite"></div>
			<div class="mws-hint">The tab keeps the Minason Web name and icon; this adds a short descriptive label.</div>
		</section>`;

	const labelInput = el.querySelector<HTMLInputElement>("#mws-tab-label")!;
	const saved = el.querySelector<HTMLElement>(".mws-saved")!;
	labelInput.value = ls.get(TAB_LABEL_KEY, "");
	el.querySelector(".mws-close")!.addEventListener("click", closeSettings);
	el.querySelector<HTMLButtonElement>("[data-tab-save]")!.addEventListener("click", () => {
		const label = labelInput.value.trim().slice(0, 48);
		ls.set(TAB_LABEL_KEY, label);
		applyTabIdentity();
		saved.textContent = label ? "Saved: Minason Web — " + label : "Tab label cleared.";
	});
	el.querySelector<HTMLButtonElement>("[data-tab-reset]")!.addEventListener("click", () => {
		labelInput.value = "";
		ls.set(TAB_LABEL_KEY, "");
		applyTabIdentity();
		saved.textContent = "Minason Web title restored.";
	});
	const mark = () => {
		el.querySelectorAll<HTMLButtonElement>("[data-theme]").forEach((button) => {
			button.classList.toggle("on", button.dataset.theme === T?.current);
		});
		el.querySelectorAll<HTMLButtonElement>("[data-engine]").forEach((button) => {
			button.classList.toggle("on", button.dataset.engine === engine());
		});
	};
	el.addEventListener("click", (event) => {
		const target = event.target as Element | null;
		const button = target?.closest("button") as HTMLButtonElement | null;
		if (!button) return;
		if (button.dataset.theme) T?.set(button.dataset.theme);
		if (button.dataset.engine) ls.set("mw-engine", button.dataset.engine);
		mark();
	});
	mark();
	document.body.appendChild(backdrop);
	document.body.appendChild(el);
	settingsBackdrop = backdrop;
	pop = el;
	document.addEventListener("keydown", onSettingsKeydown);
}

// The transport created in index.tsx starts on this selected Wisp endpoint.
let transportBoundWisp = getActiveWispUrl(demoSettingsStore.wispUrl);
let transportReconnectNeeded = false;
let transportReconnectInFlight = false;

async function rebindTransportToActiveWisp() {
	const url = getActiveWispUrl(demoSettingsStore.wispUrl);
	if (getWispStatus(url).state !== "connected") return;
	if (url !== transportBoundWisp) transportReconnectNeeded = true;
	if (!transportReconnectNeeded || transportReconnectInFlight) return;
	// The first Wisp handshake can finish before Controller has been constructed.
	if (!controller) return;

	transportReconnectInFlight = true;
	try {
		await controller.wait();
		const saved = localStorage.getItem("mw-transport");
		const kind = saved === "epoxy" ? "epoxy" : "libcurl";
		const transportUrl = await getWispTransportUrl(url);
		const transport = getTransport(transportUrl, kind);
		await transport.init();
		controller.setTransport(transport);
		transportBoundWisp = url;
		transportReconnectNeeded = false;
		console.info("Minason Web: proxy transport reconnected to Wisp", url);
	} catch (error) {
		console.warn("Minason Web: automatic Wisp transport recovery failed", error);
		transportReconnectNeeded = true;
	} finally {
		transportReconnectInFlight = false;
	}
}

/* ---------- Wisp connection status ---------- */
let wispStatusPanel: HTMLDivElement | null = null;

function updateWispDot() {
	const dot = document.getElementById("mw-wisp-dot");
	if (!dot) return;
	const active = getActiveWispUrl(demoSettingsStore.wispUrl);
	const status = getWispStatus(active);
	dot.classList.toggle("connected", status.state === "connected");
	dot.classList.toggle("connecting", status.state === "connecting");
	dot.classList.toggle("failed", status.state === "failed" || status.state === "idle");
	dot.setAttribute("aria-label", "Wisp connection: " + status.state + ". View connection status.");
	dot.setAttribute("title", "Wisp: " + status.state);
}

function closeWispPanel() {
	wispStatusPanel?.remove();
	wispStatusPanel = null;
}

function toggleWispStatusPanel(event?: Event) {
	event?.stopPropagation();
	if (wispStatusPanel) {
		closeWispPanel();
		return;
	}
	const active = getActiveWispUrl(demoSettingsStore.wispUrl);
	const status = getWispStatus(active);
	const label =
		status.state === "connected" ? "Connected" :
		status.state === "connecting" ? "Connecting" :
		status.state === "failed" ? status.error || "Connection failed" : "Not checked";
	const backdrop = document.createElement("div");
	backdrop.style.cssText = "position:fixed;inset:0;z-index:2147482998;background:rgba(0,0,0,.76);";
	backdrop.addEventListener("click", closeWispPanel);
	const panel = document.createElement("div");
	panel.style.cssText = "position:fixed;top:82px;right:12px;z-index:2147483000;width:min(360px,calc(100vw - 24px));box-sizing:border-box;padding:18px;border:1px solid rgba(255,255,255,.2);border-radius:20px;background:#171827;color:#f5f5ff;font:600 12px system-ui,sans-serif;box-shadow:0 24px 72px rgba(0,0,0,.72);";
	const header = document.createElement("div");
	header.style.cssText = "display:flex;justify-content:space-between;align-items:center;gap:12px;";
	const title = document.createElement("strong");
	title.textContent = "Wisp connection status";
	const close = document.createElement("button");
	close.type = "button";
	close.textContent = "×";
	close.style.cssText = "border:1px solid rgba(255,255,255,.2);border-radius:50%;width:28px;height:28px;background:#292b40;color:white;font-size:18px;";
	close.addEventListener("click", closeWispPanel);
	header.append(title, close);
	const state = document.createElement("p");
	state.style.cssText = "margin:14px 0 5px;font-size:15px;font-weight:800;";
	state.textContent = label;
	const endpoint = document.createElement("p");
	endpoint.style.cssText = "margin:0;color:#bec0d4;font-size:11px;overflow-wrap:anywhere;";
	endpoint.textContent = active === MINASON_WISP_URL ? "Minason Wisp" : active;
	panel.append(header, state, endpoint);
	document.body.appendChild(backdrop);
	document.body.appendChild(panel);
	wispStatusPanel = panel;
}

function handleToolbarActionClick(event: MouseEvent) {
	const target = event.target as Element | null;
	if (!target || typeof target.closest !== "function") return;
	if (target.closest("#mw-wisp-dot")) {
		event.preventDefault();
		event.stopPropagation();
		toggleWispStatusPanel(event);
		return;
	}
	if (target.closest("#mw-settings-button, button[aria-label='Settings']")) {
		event.preventDefault();
		event.stopPropagation();
		toggleSettings(event);
	}
}
document.addEventListener("click", handleToolbarActionClick, true);

let lastWispRefresh = 0;
function refreshActiveWispStatus() {
	updateWispDot();
	const now = Date.now();
	if (now - lastWispRefresh < 10000) return;
	const url = getActiveWispUrl(demoSettingsStore.wispUrl);
	const state = getWispStatus(url).state;
	if (state === "idle" || state === "failed") {
		lastWispRefresh = now;
		void connectWisp(url, 3000).finally(updateWispDot);
	}
}
window.addEventListener("mw-wisp-status", () => {
	updateWispDot();
	const active = getActiveWispUrl(demoSettingsStore.wispUrl);
	const state = getWispStatus(active).state;
	if (active !== transportBoundWisp || state === "failed" || state === "idle") {
		transportReconnectNeeded = true;
	}
	if (state === "connected") void rebindTransportToActiveWisp();
});
window.addEventListener("focus", refreshActiveWispStatus);
document.addEventListener("visibilitychange", () => {
	if (!document.hidden) refreshActiveWispStatus();
});

/* ---------- omnibox ---------- */
export const Omnibox: Component = function (cx) {
	return (
		<form
			class="url-form"
			on:submit={(e: SubmitEvent) => {
				e.preventDefault();
				go(browserState.url);
			}}
		>
			<div class="browser-omnibox-shell">
				<div class="omnibox-nav">
					<button type="button" class="nav-btn" aria-label="Back" on:click={() => browserState.frame?.back()}>
						<span class="material-symbols-outlined">arrow_back</span>
					</button>
					<button type="button" class="nav-btn" aria-label="Forward" on:click={() => browserState.frame?.forward()}>
						<span class="material-symbols-outlined">arrow_forward</span>
					</button>
					<button type="button" class="nav-btn" aria-label="Reload" on:click={() => browserState.frame?.reload()}>
						<span class="material-symbols-outlined">refresh</span>
					</button>
					<button type="button" class="nav-btn" aria-label="Home" on:click={() => home.go()}>
						<span class="material-symbols-outlined">home</span>
					</button>
				</div>
				<div class="url-wrap">
					<button
						id="mw-wisp-dot"
						type="button"
						class="url-dot failed"
						aria-label="Wisp connection: not connected. Open Wisp connections."
						title="Wisp: not connected · Manage connections"
						on:click={(e: Event) => toggleWispPanel(e)}
					></button>
					<input
						id="search"
						class="url-input"
						type="text"
						value={use(browserState.url)}
						on:input={(e: Event) => (browserState.url = (e.target as HTMLInputElement).value)}
						spellcheck="false"
						placeholder="Search or enter address"
					/>
				</div>
				<div class="omnibox-nav">
					<button type="button" class="nav-btn" aria-label="Bookmark this page" on:click={() => addBookmark(browserState.url)}>
						<span class="material-symbols-outlined">bookmark</span>
					</button>
					<button
						type="button"
						class="nav-btn"
						aria-label="Fullscreen"
						on:click={() =>
							document.fullscreenElement
								? document.exitFullscreen()
								: document.documentElement.requestFullscreen()
						}
					>
						<span class="material-symbols-outlined">fullscreen</span>
					</button>
					<button type="button" class="nav-btn" id="mw-settings-button" aria-label="Settings" on:click={(e: Event) => toggleSettings(e)}>
						<span class="material-symbols-outlined">tune</span>
					</button>
				</div>
			</div>
		</form>
	);
};
Omnibox.style = css`
	:scope {
		display: flex;
		align-items: center;
		background: transparent;
		padding: 4px 10px 8px;
		min-width: 0;
		width: 100%;
		box-sizing: border-box;
	}
	.browser-omnibox-shell {
		display: flex;
		width: 100%;
		align-items: center;
		gap: 0.5em;
		min-width: 0;
		flex: 1;
	}
	.omnibox-nav {
		display: flex;
		align-items: center;
		gap: 0.1em;
	}
	.nav-btn {
		border: 0;
		background: transparent;
		color: var(--mw-mut, #9a9ab4);
		width: 2.1em;
		height: 2.1em;
		padding: 0;
		border-radius: 50%;
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		transition:
			background 0.25s,
			color 0.25s,
			transform 0.4s cubic-bezier(0.34, 1.5, 0.5, 1);
	}
	.nav-btn:hover {
		background: var(--mw-line, rgba(255, 255, 255, 0.1));
		color: var(--mw-fg, #ececf6);
	}
	.nav-btn:active {
		transform: scale(0.88);
	}
	.browser-omnibox-shell .material-symbols-outlined {
		font-size: 19px !important;
		line-height: 1 !important;
		font-variation-settings:
			"OPSZ" 20,
			"wght" 300,
			"FILL" 0,
			"GRAD" 0;
	}
	.url-wrap {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		position: relative;
		gap: 0;
	}
	.url-dot {
		position: static;
		flex: none;
		width: 9px;
		height: 9px;
		min-width: 9px;
		margin: 0 10px 0 15px;
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: #ff453a;
		box-shadow: 0 0 0 3px rgba(255,69,58,.11), 0 0 12px rgba(255,69,58,.7);
		cursor: pointer;
		transition: background .25s, box-shadow .35s, transform .25s;
	}
	.url-dot:hover { transform: scale(1.18); }
	.url-dot.connected {
		background: #30d158;
		box-shadow: 0 0 0 3px rgba(48,209,88,.11), 0 0 13px rgba(48,209,88,.8);
	}
	.url-dot.connecting {
		background: #ffd60a;
		box-shadow: 0 0 0 3px rgba(255,214,10,.12), 0 0 13px rgba(255,214,10,.8);
		animation: mw-dot-pulse 1s ease-in-out infinite;
	}
	.url-dot.failed {
		background: #ff453a;
		box-shadow: 0 0 0 3px rgba(255,69,58,.11), 0 0 12px rgba(255,69,58,.7);
	}
	@keyframes mw-dot-pulse { 50% { opacity: .45; } }
	.url-input {
		box-sizing: border-box;
		flex: 1;
		min-width: 0;
		width: 100%;
		height: 2.5em;
		padding: 0 14px 0 0 !important;
		font-size: 0.9em;
		color: var(--mw-fg, #ececf6);
	}
	.url-input::placeholder {
		color: var(--mw-mut, #9a9ab4);
	}
	.nav-btn { flex: none; }
	@media (max-width: 900px) {
		.browser-omnibox-shell { gap: 0.25em; }
		.omnibox-nav { gap: 0; }
		.nav-btn { width: 1.9em; height: 1.9em; }
		.url-dot { margin-left: 10px; margin-right: 8px; }
	}
	@media (max-width: 640px) {
		:scope { padding: 3px 6px 6px; }
		.browser-omnibox-shell { gap: 2px; }
		.nav-btn { width: 1.72em; height: 1.82em; }
		.browser-omnibox-shell .material-symbols-outlined { font-size: 17px !important; }
		.url-dot { width: 8px; height: 8px; min-width: 8px; margin: 0 7px 0 8px; }
		.url-input { font-size: 0.84em; padding-right: 7px !important; }
	}
	@media (max-width: 390px) {
		.nav-btn { width: 1.58em; height: 1.75em; }
		.browser-omnibox-shell .material-symbols-outlined { font-size: 16px !important; }
		.url-dot { margin-right: 6px; margin-left: 6px; }
		.url-input { font-size: 0.8em; }
	}
`;

/* ---------- browser view: holds one iframe per tab ---------- */
const BrowserView: Component<
	{},
	{},
	{
		hostel: HTMLDivElement;
	}
> = function (cx) {
	cx.mount = async () => {
		updateWispDot();
		await controller.wait();
		const activeWisp = getActiveWispUrl(demoSettingsStore.wispUrl);
		if (activeWisp !== transportBoundWisp) transportReconnectNeeded = true;
		transportReconnectNeeded =
			transportReconnectNeeded ||
			getWispStatus(transportBoundWisp).state !== "connected";
		initTabs(this.hostel);
		const wait = () =>
			document.getElementById("mw-tabs")
				? renderStrip()
				: requestAnimationFrame(wait);
		wait();
	};

	return (
		<div class="tab-panel browser-view">
			<div class="mw-host" this={use(this.hostel)}></div>
		</div>
	);
};

BrowserView.style = css`
	:scope {
		flex: 1;
		width: 100%;
		min-width: 0;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
	.mw-host {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}
`;

export default BrowserView;
