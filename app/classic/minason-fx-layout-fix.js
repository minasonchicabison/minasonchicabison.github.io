/* Minason FX layout hotfix: keep particle effects from covering the document. */
(function () {
  "use strict";
  if (window.__minasonFxLayoutFixLoaded) return;
  window.__minasonFxLayoutFixLoaded = true;

  var style = document.createElement("style");
  style.setAttribute("data-mw-fx-layout-fix", "2");
  style.textContent = [
    ".fx-layer{position:fixed!important;inset:auto!important;top:0!important;left:0!important;width:0!important;height:0!important;min-width:0!important;min-height:0!important;overflow:visible!important;pointer-events:none!important;background:transparent!important;z-index:2147483600!important}",
    ".fx-layer>i{display:none!important}",
    "#mw-boot-screen{position:fixed!important;inset:0!important;top:0!important;right:0!important;bottom:0!important;left:0!important;width:100vw!important;height:100vh!important;min-width:100vw!important;min-height:100vh!important;display:grid!important;place-items:center!important;box-sizing:border-box!important}",
    "#mw-boot-screen>.mw-boot-content{position:relative!important;margin:auto!important;width:min(360px,calc(100vw - 48px))!important;max-width:calc(100vw - 48px)!important}"
  ].join("\n");
  (document.head || document.documentElement).appendChild(style);
})();