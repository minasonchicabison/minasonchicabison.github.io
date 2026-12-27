/* Minason Web v2 interface layer. Styling only: loads last and overrides older styles. */
(function () {
  "use strict";
  if (document.getElementById("mw-ui-v2")) return;
  var s = document.createElement("style");
  s.id = "mw-ui-v2";
  s.textContent = `
:root{--u-s1:color-mix(in srgb,var(--mw-bg) 92%,#fff);--u-s2:color-mix(in srgb,var(--mw-bg) 86%,#fff);--u-line:rgba(255,255,255,.09);--mw-line:var(--u-line)}
html,body,body>div{background:var(--mw-bg)!important;background-image:none!important}
html body .top-bar{background:var(--u-s1)!important;backdrop-filter:none;-webkit-backdrop-filter:none;box-shadow:none;border-bottom:1px solid var(--u-line)!important;padding:6px 8px!important;gap:6px!important}
html body .mwt{border-radius:8px;border:1px solid transparent;box-shadow:none;font-weight:550;transition:background .15s,color .15s;transform:none}
html body .mwt.on{background:var(--u-s2);border-color:var(--u-line);box-shadow:inset 0 -2px 0 var(--mw-accent)}
html body .mwt-add,html body .mwt-x,html body .nav-btn{border-radius:7px}
html body .url-wrap,html body .url-form{min-width:0;flex:1 1 auto}
html body .top-bar .url-input,html body .top-bar input{background:var(--mw-bg)!important;border-radius:9px!important;border:1px solid var(--u-line)!important;box-shadow:none!important;min-height:34px}
html body .top-bar input:focus{border-color:var(--mw-accent)!important;box-shadow:0 0 0 3px color-mix(in srgb,var(--mw-accent) 24%,transparent)!important}
html body .chip{border-radius:8px}
html body .top-bar .mwc-btn,html body #mw-ai-btn,html body #mw-games-toggle:not(.mw-games-floating){height:34px;min-width:34px;margin:0 0 0 4px;border-radius:9px!important;background:var(--u-s2)!important;border:1px solid var(--u-line)!important;box-shadow:none;color:var(--mw-fg)!important;font-weight:600;transition:border-color .15s,background .15s}
html body .top-bar .mwc-btn:hover,html body #mw-ai-btn:hover,html body #mw-games-toggle:hover{border-color:var(--mw-accent)!important}
html body .top-bar .mwc-btn{order:1}html body .top-bar #mw-ai-btn{order:2}html body .top-bar #mw-games-toggle{order:3}
html body .mws,html body .mwc-panel,html body #mw-ai,html body .mww-card,html body .mww-pop,html body .mwsch-card{border-radius:14px!important;background:var(--u-s1)!important;border:1px solid var(--u-line)!important;box-shadow:0 18px 50px rgba(0,0,0,.45)!important}
html body .mwg-card,html body .mww-rel{border-radius:10px;box-shadow:none}
html body .mwg-btn,html body .mwg-chip,html body .mww-btn,html body .tab-panel button:not(.tab-button){border-radius:8px!important}
html body .mww-tg{border-radius:5px}
html body .mww-spot{border-radius:10px}
html body #mw-boot-screen{background:var(--mw-bg)!important}
html body #mw-boot-screen::before,html body #mw-boot-screen::after,html body .mw-boot-spinner+.mw-boot-core::after,#xsnow,#xtree{display:none!important}
html body .mw-boot-core{background:var(--u-s2);border-radius:12px;box-shadow:none}
html body .mw-boot-emblem::before,html body .mw-boot-emblem::after{display:none}
html body .mw-boot-wordmark{letter-spacing:.02em}
@media(max-width:640px){html body .top-bar{padding:4px 5px!important}html body .top-bar #mw-games-toggle .mw-games-label,html body #mw-ai-btn span+span{display:none}html body .top-bar .mwc-btn,html body #mw-ai-btn,html body #mw-games-toggle:not(.mw-games-floating){height:32px;min-width:32px;margin-left:2px;padding:0 7px}}
@media(prefers-reduced-motion:reduce){html body *{transition-duration:.01ms!important}}`;
  (document.head || document.documentElement).appendChild(s);
})();
