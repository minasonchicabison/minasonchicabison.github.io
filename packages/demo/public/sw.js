const workerUrl = new URL(self.location.href);
const requestedAssets = workerUrl.searchParams.get("assets") || "./";
const assetBase = new URL(requestedAssets, workerUrl);

const scopeUrl = new URL(self.registration.scope);
if (
	assetBase.origin !== self.location.origin ||
	assetBase.origin !== scopeUrl.origin ||
	!assetBase.pathname.startsWith(scopeUrl.pathname)
) {
	throw new Error("Minason service worker assets must remain inside its registered scope.");
}

const controllerWorkerUrl = new URL("controller/controller.sw.js", assetBase);
const buildId = workerUrl.searchParams.get("v");
if (buildId) controllerWorkerUrl.searchParams.set("v", buildId);
importScripts(controllerWorkerUrl.href);

addEventListener("fetch", (e) => {
	if ($scramjetController.shouldRoute(e)) {
		e.respondWith($scramjetController.route(e));
	}
});
