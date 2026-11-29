import App from "./App";
import LibcurlClient from "@mercuryworkshop/libcurl-transport";
import EpoxyClient from "@mercuryworkshop/epoxy-transport";
import { defaultConfig } from "@mercuryworkshop/scramjet";
import { Controller } from "@mercuryworkshop/scramjet-controller";
import { HttpCachePlugin } from "@mercuryworkshop/scramjet-utils";
import { DEFAULT_WISP_URL, demoSettingsStore, WISP_URLS } from "./store";
import { limitRequests } from "./request-limit";
import {
	connectWisp,
	getActiveWispUrl,
	getWispTransportUrl,
	setActiveWispUrl,
} from "./wisp-status";

declare const __MW_BUILD_ID__: string;

let app = document.getElementById("app")!;
let controller: InstanceType<typeof Controller>;
const cachePlugin = new HttpCachePlugin();

export function getTransport(
	wispOverride?: string,
	kind: string = demoSettingsStore.transport
): LibcurlClient | EpoxyClient {
	const wisp = wispOverride ?? demoSettingsStore.wispUrl;
	// Leave room for the WebSocket during HTTP connection bursts on Workers.
	const isWorkerRelay = new URL(wisp).hostname.endsWith(".workers.dev");
	if (kind === "epoxy") {
		const transport = new EpoxyClient({ wisp });
		if (isWorkerRelay) {
			transport.request = limitRequests(transport.request.bind(transport), 5);
		}
		return transport;
	}
	return new LibcurlClient({
		wisp,
		connections: isWorkerRelay ? [5, 5, 4] : undefined,
	});
}

async function pickWisp(): Promise<string> {
	// Honor the relay selected in the Wisp panel. Test it first; the normal
	// candidate loop below still provides a fallback if its handshake fails.
	const preferred = getActiveWispUrl(demoSettingsStore.wispUrl);

	const candidates = [...new Set([preferred, ...WISP_URLS])];
	for (const url of candidates) {
		if (await connectWisp(url, 3000)) {
			demoSettingsStore.wispUrl = url;
			setActiveWispUrl(url);
			return url;
		}
	}

	// Keep the browser UI available so a working custom Wisp can be added.
	demoSettingsStore.wispUrl = preferred || DEFAULT_WISP_URL;
	return demoSettingsStore.wispUrl;
}

function isCompatibleServiceWorker(
	worker: ServiceWorker | null,
	expectedWorkerUrl: URL
): worker is ServiceWorker {
	if (!worker) return false;
	try {
		const url = new URL(worker.scriptURL);
		return (
			url.origin === expectedWorkerUrl.origin &&
			url.pathname === expectedWorkerUrl.pathname &&
			url.searchParams.get("v") === expectedWorkerUrl.searchParams.get("v") &&
			url.searchParams.get("assets") === expectedWorkerUrl.searchParams.get("assets")
		);
	} catch {
		return false;
	}
}

async function waitForController(
	expectedWorkerUrl: URL,
	timeoutMs = 20000
): Promise<ServiceWorker> {
	const currentController = () => {
		const worker = navigator.serviceWorker.controller;
		return isCompatibleServiceWorker(worker, expectedWorkerUrl) ? worker : null;
	};

	// Do not start the proxy under an older worker. Its in-memory frame list
	// and routing code may be stale even though the script path is still /sw.js.
	const existing = currentController();
	if (existing) return existing;

	return await new Promise<ServiceWorker>((resolve, reject) => {
		let timer = 0;
		let settled = false;
		let registration: ServiceWorkerRegistration | null = null;
		const watchedWorkers = new Set<ServiceWorker>();

		const cleanup = () => {
			navigator.serviceWorker.removeEventListener("controllerchange", onChange);
			registration?.removeEventListener("updatefound", onUpdateFound);
			for (const worker of watchedWorkers) {
				worker.removeEventListener("statechange", onChange);
			}
			window.clearTimeout(timer);
		};

		const finish = (worker: ServiceWorker | null) => {
			if (settled || !worker) return;
			settled = true;
			cleanup();
			resolve(worker);
		};

		const onChange = () => finish(currentController());
		const watchWorker = (worker: ServiceWorker | null) => {
			if (!worker || watchedWorkers.has(worker)) return;
			watchedWorkers.add(worker);
			worker.addEventListener("statechange", onChange);
		};
		const onUpdateFound = () => watchWorker(registration?.installing ?? null);

		navigator.serviceWorker.addEventListener("controllerchange", onChange);
		timer = window.setTimeout(() => {
			if (settled) return;
			settled = true;
			cleanup();
			reject(
				new Error(
					"The updated Minason Web worker did not take control. Reload the page and try again."
				)
			);
		}, timeoutMs);

		void navigator.serviceWorker.ready.then((readyRegistration) => {
			if (settled) return;
			registration = readyRegistration;
			registration.addEventListener("updatefound", onUpdateFound);
			watchWorker(registration.installing);
			watchWorker(registration.waiting);
			onChange();

			// Force a fresh update check, then wait until this build controls
			// the page. updateViaCache:"none" is also set during registration.
			void registration.update().then(() => {
				watchWorker(registration?.installing ?? null);
				watchWorker(registration?.waiting ?? null);
				onChange();
			}).catch(() => {});
		}).catch(() => {});

		onChange();
	});
}

function updateBoot(caption: string, status: string, progress: number) {
	const captionNode = document.getElementById("mw-boot-caption");
	const statusNode = document.getElementById("mw-boot-status");
	const fill = document.querySelector<HTMLElement>(".mw-boot-track span");
	if (captionNode) captionNode.textContent = caption;
	if (statusNode) statusNode.textContent = status;
	if (fill) fill.style.width = Math.max(0, Math.min(96, progress)) + "%";
}

async function init() {
	updateBoot("Waking up your workspace", "INITIALIZING BROWSER", 8);
	try {
		if (!("serviceWorker" in navigator)) {
			throw new Error("This browser does not support the service needed to run Minason Web.");
		}

		const documentBaseUrl = new URL("./", location.href);
		const configuredAssetBase =
			(window as Window & { __MW_ASSET_BASE__?: string }).__MW_ASSET_BASE__ ?? "./";
		const assetBaseUrl = new URL(configuredAssetBase, documentBaseUrl);
		if (
			assetBaseUrl.origin !== documentBaseUrl.origin ||
			!assetBaseUrl.pathname.startsWith(documentBaseUrl.pathname)
		) {
			throw new Error("Minason Web asset paths must stay inside this document's directory.");
		}
		const assetPathPrefix =
			assetBaseUrl.pathname.slice(documentBaseUrl.pathname.length) || "./";
		const buildAsset = (path: string): string => {
			const assetPath = path.startsWith("/") ? path.slice(1) : path;
			const assetUrl = new URL(assetPath, assetBaseUrl);
			assetUrl.searchParams.set("v", __MW_BUILD_ID__);
			return assetUrl.href;
		};

		const serviceWorkerUrl = new URL("sw.js", documentBaseUrl);
		serviceWorkerUrl.searchParams.set("assets", assetPathPrefix);
		serviceWorkerUrl.searchParams.set("v", __MW_BUILD_ID__);
		await navigator.serviceWorker.register(serviceWorkerUrl.href, {
			scope: documentBaseUrl.pathname,
			updateViaCache: "none",
		});

		updateBoot("Preparing your browser engine", "SETTING UP YOUR WORKSPACE", 23);
		const readySw = await waitForController(serviceWorkerUrl);
		updateBoot("Finding the fastest available route", "CHECKING NETWORK RELAYS", 39);
		const wisp = await pickWisp();
		updateBoot("Connecting your browser", "STARTING NETWORK TRANSPORT", 59);
		const savedTransport = localStorage.getItem("mw-transport");
		const primaryKind: "epoxy" | "libcurl" =
			savedTransport === "epoxy" || savedTransport === "libcurl"
				? savedTransport
				: "libcurl";
		demoSettingsStore.transport = primaryKind;
		const fallbackKind = primaryKind === "epoxy" ? "libcurl" : "epoxy";

		const startController = async (kind: "epoxy" | "libcurl") => {
			const transportUrl = await getWispTransportUrl(wisp);
			const transport = getTransport(transportUrl, kind);
			updateBoot("Building your browsing session", "INITIALIZING TRANSPORT", 73);
			await transport.init();
			const instance = new Controller({
				serviceworker: readySw,
				transport,
				config: {
					prefix: new URL("~/sj/", documentBaseUrl).pathname,
					scramjetPath: buildAsset("scramjet/scramjet.js"),
					injectPath: buildAsset("controller/controller.inject.js"),
					wasmPath: buildAsset("scramjet/scramjet.wasm"),
				},
				scramjetConfig: defaultConfig,
			});
			await instance.wait();
			updateBoot("Opening your workspace", "PREPARING YOUR TABS", 88);
			return instance;
		};

		try {
			controller = await startController(primaryKind);
		} catch (err) {
			console.warn(
				primaryKind + " transport initialization failed, trying " + fallbackKind,
				err
			);
			controller = await startController(fallbackKind);
			demoSettingsStore.transport = fallbackKind;
			localStorage.setItem("mw-transport", fallbackKind);
		}
		console.log(controller);
		updateBoot("Loading your homepage", "FINALIZING YOUR WORKSPACE", 96);
	} catch (e) {
		console.error("Error during Minason Web startup:", e);
		throw e;
	}
}

async function mount() {
	try {
		const root = <App />;
		app.replaceWith(root);
	} catch (e) {
		let err = e as any;
		app.replaceWith(
			document.createTextNode(
				`Error mounting: ${"message" in err ? err.message : err}`
			)
		);
		console.error(err);
		throw e;
	}
}

init()
	.then(() => mount())
	.catch((error) => {
		app.innerText = "Failed to initialize Minason Web: " +
			(error instanceof Error ? error.message : String(error));
		window.dispatchEvent(new CustomEvent("mw-initial-error", {
			detail: error instanceof Error ? error.message : String(error),
		}));
		console.error(error);
	});
export { controller, cachePlugin };
