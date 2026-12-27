/* Minason Web: welcome + changelog popup (once per update) and a quick guided tour.
   Loaded by minason-chat.js. Add a new entry at the TOP of CHANGELOG for every update and bump nothing else:
   the popup shows again automatically for everyone whenever the newest version changes. */
(function () {
  "use strict";
  if (window.__mwWelcomeLoaded) return;
  window.__mwWelcomeLoaded = true;

  /* Newest first. Keep each line to a few words: [TAG, text] where TAG is NEW, FIX or BETTER.
     Add a new entry at the TOP for every update; the popup shows again for everyone when the top version changes. */
  var CHANGELOG = [
    {
      v: "2.0", date: "Dec 2026", title: "New professional interface",
      items: [
        ["NEW", "Redesigned toolbar, tabs, panels and loading screen"],
        ["BETTER", "Chat, AI and Games grouped beside the address bar"],
        ["BETTER", "New Graphite default theme and faster startup"],
        ["BETTER", "Christmas theme and snow retired"]
      ]
    },
    {
      v: "2.9.7", date: "Dec 2026", title: "Minason Play refresh",
      items: [
        ["BETTER", "Remove locally hosted game files and load from hosted catalogs"],
        ["NEW", "Hourly featured games, favorites, recently played and playtime"],
        ["BETTER", "Save supported game progress and show download progress"]
      ]
    },
    {
      v: "2.9.6", date: "Dec 2026", title: "GN-Math games",
      items: [
        ["NEW", "Add the GN-Math game catalog to Minason"],
        ["BETTER", "Load game covers and game files from the hosted library"]
      ]
    },
    {
      v: "2.9.5", date: "Dec 2026", title: "Games fixes",
      items: [
        ["FIX", "Games panel now renders correctly on Minason"],
        ["FIX", "Games button opens the catalog reliably"],
        ["BETTER", "Load the free hosted game catalog without an API key"]
      ]
    },
    {
      v: "2.9.4", date: "Dec 2026", title: "Minason Games",
      items: [
        ["NEW", "Games button in the browser toolbar"],
        ["NEW", "Browse and play games from one catalog"],
        ["FIX", "Keep Games button visible while the toolbar loads"]
      ]
    },
    {
      v: "2.9.3", date: "Dec 2026", title: "Chat startup fix",
      items: [
        ["FIX", "Restore chat initialization on embedded pages"]
      ]
    },
    {
      v: "2.9.2", date: "Dec 2026", title: "Chat launcher fix",
      items: [
        ["FIX", "Keep the chat button visible on CDN-hosted pages"]
      ]
    },
    {
      v: "2.9.1", date: "Dec 2026", title: "Chat button fix",
      items: [
        ["FIX", "Chat button appears when embedded or loaded from a CDN"]
      ]
    },
    {
      v: "2.9.0", date: "Dec 2026", title: "Cleaner chat, custom roles",
      items: [
        ["NEW", "Announcements pop up for everyone"],
        ["NEW", "Custom staff roles with their own name and color"],
        ["NEW", "GIF and sticker favorites"],
        ["NEW", "Snowplow clears the Christmas snow"],
        ["FIX", "Ended announcements can't be ended again"],
        ["BETTER", "Tidier chat on small screens"],
        ["BETTER", "Shorter update notes"]
      ]
    },
    {
      v: "2.1.0", date: "Dec 2026", title: "Profiles and staff tools",
      items: [
        ["NEW", "OWNER and MOD tags"],
        ["NEW", "Profiles with photos and name history"],
        ["NEW", "Direct messages, 1:1 calls and replies"],
        ["NEW", "Vice City theme"]
      ]
    },
    {
      v: "1.x", date: "Earlier", title: "Where it started",
      items: [
        ["NEW", "Group calls in Minason Chat"],
        ["NEW", "Christmas theme and a new loading screen"]
      ]
    }
  ];
  var VERSION = CHANGELOG[0].v;
  var LS_SEEN = "mw-seen-version", LS_TOUR = "mw-tour-done";
  var SECONDS = 5;

  function lsGet(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function $(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }

  var CSS = [
    ".mww,.mww *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text',system-ui,'Manrope Variable',sans-serif;-webkit-font-smoothing:antialiased}",
    ".mww-ov{position:fixed;inset:0;z-index:2147483500;display:grid;place-items:center;padding:18px;background:rgba(4,4,10,.62) !important;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);animation:mwwFade .35s both}",
    ".mww-card{width:min(440px,100%);max-height:88vh;overflow:auto;padding:26px 22px 18px;border-radius:28px;color:#fff;background:linear-gradient(180deg,rgba(255,255,255,.1),rgba(255,255,255,.03)),rgba(24,24,30,.94);border:1px solid rgba(255,255,255,.14);box-shadow:0 40px 100px rgba(0,0,0,.65),inset 0 1px 0 rgba(255,255,255,.16);animation:mwwPop .5s cubic-bezier(.34,1.4,.5,1) both}",
    ".mww-card h2{margin:0 0 2px;font-size:24px;font-weight:800;letter-spacing:-.02em}",
    ".mww-card h2 span{color:var(--mw-accent,#8f7cff)}",
    ".mww-sub{margin:0 0 14px;color:#9a9ab4;font-size:13px}",
    ".mww-rel{margin:14px 0 6px;padding:12px 14px;border-radius:16px;background:rgba(255,255,255,.06)}",
    ".mww-rel b{display:flex;justify-content:space-between;font-size:14px}",
    ".mww-rel b i{font-style:normal;font-weight:600;color:#9a9ab4;font-size:12px}",
    ".mww-rel ul{margin:8px 0 0;padding-left:18px;font-size:13.5px;line-height:1.45;color:#dcdcea}",
    ".mww-rel li{margin:3px 0}",
    ".mww-rel ul{list-style:none;padding:0;margin:10px 0 0}",
    ".mww-it{display:flex;align-items:center;gap:10px;margin:0;padding:7px 0;font-size:14px;line-height:1.3;color:#f2f2f8}",
    ".mww-it+.mww-it{border-top:1px solid rgba(255,255,255,.07)}",
    ".mww-tg{flex:none;min-width:54px;padding:3px 0;border-radius:7px;text-align:center;font-size:10px;font-weight:800;letter-spacing:.06em}",
    ".mww-tg.new{background:rgba(48,209,88,.18);color:#30d158}",
    ".mww-tg.fix{background:rgba(255,159,10,.18);color:#ff9f0a}",
    ".mww-tg.better{background:rgba(10,132,255,.2);color:#64a8ff}",
    ".mww-row{display:flex;gap:8px;margin-top:14px}",
    ".mww-btn{flex:1;height:46px;border:0 !important;border-radius:15px;font-size:15px;font-weight:700;cursor:pointer;color:#fff !important;background:var(--mw-accent,#8f7cff) !important;transition:transform .3s cubic-bezier(.34,1.56,.64,1),opacity .25s}",
    ".mww-btn:active{transform:scale(.97)}",
    ".mww-btn:disabled{opacity:.45;cursor:default;transform:none}",
    ".mww-btn.ghost{background:rgba(120,120,128,.3) !important;flex:none;padding:0 18px}",
    ".mww-bar{height:3px;margin-top:10px;border-radius:2px;background:rgba(255,255,255,.1);overflow:hidden}",
    ".mww-bar i{display:block;height:100%;width:100%;background:var(--mw-accent,#8f7cff);transform-origin:left;transition:transform 1s linear}",
    /* tour */
    ".mww-tour{position:fixed;inset:0;z-index:2147483600;background:transparent !important}",
    ".mww-spot{position:fixed;border-radius:16px;box-shadow:0 0 0 9999px rgba(4,4,10,.34),0 0 0 2px var(--mw-accent,#8f7cff),0 0 30px var(--mw-accent,#8f7cff);transition:top .5s cubic-bezier(.3,1,.4,1),left .5s cubic-bezier(.3,1,.4,1),width .5s cubic-bezier(.3,1,.4,1),height .5s cubic-bezier(.3,1,.4,1),opacity .3s;pointer-events:none}",
    ".mww-spot.none{box-shadow:0 0 0 9999px rgba(4,4,10,.34);opacity:1;border-radius:0;width:0 !important;height:0 !important}",
    ".mww-pop{position:fixed;width:min(330px,calc(100vw - 24px));padding:18px 18px 14px;border-radius:22px;color:#fff;background:rgba(28,28,36,.97);border:1px solid rgba(255,255,255,.15);box-shadow:0 24px 70px rgba(0,0,0,.6);transition:top .5s cubic-bezier(.3,1,.4,1),left .5s cubic-bezier(.3,1,.4,1),opacity .25s,transform .4s cubic-bezier(.34,1.4,.5,1)}",
    ".mww-pop.swap{opacity:0;transform:scale(.96)}",
    ".mww-pop h3{margin:0 0 5px;font-size:17px;font-weight:800;letter-spacing:-.01em}",
    ".mww-pop p{margin:0;font-size:14px;line-height:1.45;color:#d6d6e4}",
    ".mww-dots{display:flex;gap:5px;margin:12px 0 0}",
    ".mww-dots i{width:6px;height:6px;border-radius:3px;background:rgba(255,255,255,.2);transition:width .3s,background .3s}",
    ".mww-dots i.on{width:18px;background:var(--mw-accent,#8f7cff)}",
    ".mww-pop .mww-row{margin-top:12px}",
    ".mww-pop .mww-btn{height:40px;font-size:14px;border-radius:13px}",
    ".mww-skip{border:0 !important;background:none !important;color:#9a9ab4 !important;font-size:13px;font-weight:600;cursor:pointer;padding:0 6px}",
    "@keyframes mwwFade{from{opacity:0}to{opacity:1}}",
    "@keyframes mwwPop{from{opacity:0;transform:scale(.9) translateY(14px)}to{opacity:1;transform:none}}",
    "@media (prefers-reduced-motion:reduce){.mww *,.mww-spot,.mww-pop{animation:none !important;transition-duration:.01ms !important}}"
  ].join("\n");

  var styled = false;
  function style() {
    if (styled) return;
    styled = true;
    var st = document.createElement("style");
    st.textContent = CSS;
    document.head.appendChild(st);
  }

  /* ---------- welcome / changelog ---------- */
  function showWelcome(first) {
    style();
    var ov = $("div", "mww mww-ov");
    var card = $("div", "mww-card");
    var h = $("h2");
    h.appendChild(document.createTextNode(first ? "Welcome to " : "What's new in "));
    h.appendChild($("span", "", first ? "Minason Web" : "v" + VERSION));
    card.appendChild(h);
    card.appendChild($("p", "mww-sub", first ? "Here's what's been added so far." : "Here's what changed since your last visit."));
    CHANGELOG.slice(0, first ? 2 : 1).forEach(function (r) {
      var box = $("div", "mww-rel");
      var b = $("b");
      b.appendChild(document.createTextNode("v" + r.v + " \u00b7 " + r.title));
      b.appendChild($("i", "", r.date));
      box.appendChild(b);
      var ul = $("ul");
      r.items.forEach(function (it) {
        var tag = typeof it === "string" ? "NEW" : it[0], txt = typeof it === "string" ? it : it[1];
        var li = $("li", "mww-it");
        li.appendChild($("span", "mww-tg " + String(tag).toLowerCase(), tag));
        li.appendChild($("span", "mww-tx", txt));
        ul.appendChild(li);
      });
      box.appendChild(ul);
      card.appendChild(box);
    });
    var row = $("div", "mww-row");
    var ok = $("button", "mww-btn", "OK (" + SECONDS + ")"); ok.type = "button"; ok.disabled = true;
    row.appendChild(ok);
    var tourBtn = null;
    if (!first) {
      tourBtn = $("button", "mww-btn ghost", "Tour"); tourBtn.type = "button"; tourBtn.disabled = true;
      row.appendChild(tourBtn);
    }
    card.appendChild(row);
    var bar = $("div", "mww-bar"), fill = $("i");
    bar.appendChild(fill); card.appendChild(bar);
    ov.appendChild(card);
    document.body.appendChild(ov);

    var left = SECONDS;
    requestAnimationFrame(function () { requestAnimationFrame(function () { fill.style.transitionDuration = SECONDS + "s"; fill.style.transform = "scaleX(0)"; }); });
    fill.style.transitionTimingFunction = "linear";
    var iv = setInterval(function () {
      left--;
      if (left > 0) { ok.textContent = "OK (" + left + ")"; return; }
      clearInterval(iv);
      ok.textContent = "OK"; ok.disabled = false;
      if (tourBtn) tourBtn.disabled = false;
    }, 1000);
    function close(thenTour) {
      lsSet(LS_SEEN, VERSION);
      ov.style.transition = "opacity .25s"; ov.style.opacity = "0";
      setTimeout(function () {
        if (ov.parentNode) ov.parentNode.removeChild(ov);
        if (thenTour) startTour();
        else if (first && !lsGet(LS_TOUR)) offerTour();
      }, 260);
    }
    ok.addEventListener("click", function () { if (!ok.disabled) close(false); });
    if (tourBtn) tourBtn.addEventListener("click", function () { if (!tourBtn.disabled) close(true); });
  }

  /* first-timers get a friendly "want a tour?" step right after OK */
  function offerTour() { startTour(true); }

  /* ---------- tour ---------- */
  function visible(el) {
    if (!el || !el.getBoundingClientRect) return false;
    var r = el.getBoundingClientRect();
    return r.width > 4 && r.height > 4 && r.bottom > 0 && r.right > 0 && r.top < window.innerHeight && r.left < window.innerWidth;
  }
  /* find the first visible element matching any selector, then any element whose title/aria/text matches the regex */
  function find(sels, re) {
    var i, list, j;
    for (i = 0; i < (sels || []).length; i++) {
      try {
        list = document.querySelectorAll(sels[i]);
        for (j = 0; j < list.length; j++) if (visible(list[j]) && !isOurs(list[j])) return list[j];
      } catch (e) {}
    }
    if (re) {
      list = document.querySelectorAll("button,[role=button],a,[title],[aria-label],.top-bar *");
      for (j = 0; j < list.length; j++) {
        var el = list[j];
        if (isOurs(el) || !visible(el)) continue;
        var t = (el.getAttribute("title") || "") + " " + (el.getAttribute("aria-label") || "") + " " + (el.id || "") + " " + (typeof el.className === "string" ? el.className : "") + " " + ((el.children.length < 2 && el.textContent) || "");
        if (re.test(t)) return el;
      }
    }
    return null;
  }
  function isOurs(el) { return !!(el.closest && el.closest(".mww, .mwc-panel, .mwc-ov, .mwc-island, .mwc-sheet")); }

  var chat = function () { return window.minasonChat; };
  function openChat(side) {
    var c = chat();
    if (!c) return;
    if (!c.isOpen()) c.open();
    side ? c.openSide() : c.closeSide();
  }
  function chatEl(n) { var c = chat(); return c ? c.el(n) : null; }

  var STEPS = [
    { t: "Quick tour?", d: "Takes about a minute. We'll point at everything in Minason Web. You can skip any time.", intro: true },
    { t: "Tabs", d: "Each page you open gets a tab here. Hit the + to open another, and click the x on a tab to close it.",
      sels: ["#mw-tabs"] },
    { t: "Address bar", d: "Type a website or a search here and press Enter. Everything loads through the proxy.",
      sels: [".top-bar input", ".tab-bar input"] },
    { t: "Wisp dot", d: "This dot shows your Wisp connection, which is what carries the proxy traffic. Green means connected. If pages stop loading, check it first.",
      sels: ["[class*='wisp' i]", "[id*='wisp' i]", "[title*='wisp' i]", "[aria-label*='wisp' i]"], re: /wisp/i,
      fallback: "Look for the little coloured dot in the top bar: it's your Wisp connection status." },
    { t: "Settings", d: "Themes, colours, tab cloaking and the Wisp server live in Settings. Try a theme, the whole site recolours.",
      sels: ["[title*='settings' i]", "[aria-label*='settings' i]", "[id*='settings' i]", "[class*='settings' i]"], re: /setting/i,
      fallback: "Settings is in the top bar (gear icon) \u2014 themes, tab cloak and the Wisp server are there." },
    { t: "Minason Chat", d: "This button beside the address bar opens the chat. It has a red badge when you have unread messages.",
      el: function () { return chatEl("btn"); } },
    { t: "Minason AI", d: "Open the built-in assistant from the toolbar.", sels: ["#mw-ai-btn"] },
    { t: "Games", d: "Browse and play the game catalog from here.", sels: ["#mw-games-toggle"] },
    { t: "Pick a name or log in", d: "The first time you open chat you choose a name. Admins use \u201cLog in as admin\u201d on that screen.",
      pre: function () { openChat(false); }, el: function () { return chatEl("panel"); }, wait: 450 },
    { t: "Chats and people", d: "Everyone online shows up on the left. Tap \u201cEveryone\u201d for the public room, or a person for a private message. The small phone button calls them directly.",
      pre: function () { openChat(true); }, el: function () { return chatEl("side"); }, wait: 450 },
    { t: "Messages and replies", d: "Tap any message to reply to it or copy it. Admins also get delete and moderation options there, and a golden ADMIN tag beside their name.",
      pre: function () { openChat(false); }, el: function () { return chatEl("list"); }, wait: 300 },
    { t: "Stickers and GIFs", d: "The smiley button opens Giphy and Tenor stickers and GIFs. You can also paste a link.",
      pre: function () { openChat(false); }, el: function () { return chatEl("stk"); }, wait: 300 },
    { t: "Calls", d: "The green phone starts or joins the group call (or calls the person whose chat is open). Tap the call bubble at the top to open or minimise it.",
      pre: function () { openChat(false); }, el: function () { return chatEl("callBtn"); }, wait: 300 },
    { t: "You're all set", d: "That's everything. You can replay this tour any time from the changelog popup after an update.",
      pre: function () { var c = chat(); if (c) { c.closeSide(); c.close(); } }, last: true }
  ];

  var tourEl = null, tourOn = false;
  function startTour(introOnly) {
    if (tourOn) return;
    style();
    tourOn = true;
    var idx = introOnly ? 0 : 1;
    var root = $("div", "mww mww-tour");
    var spot = $("div", "mww-spot none");
    var pop = $("div", "mww-pop");
    root.appendChild(spot); root.appendChild(pop);
    document.body.appendChild(root);
    tourEl = root;
    var onResize = function () { place(); };
    window.addEventListener("resize", onResize);

    function finish() {
      tourOn = false;
      lsSet(LS_TOUR, "1");
      window.removeEventListener("resize", onResize);
      document.removeEventListener("keydown", onKey, true);
      var c = chat();
      if (c) { try { c.closeSide(); c.close(); } catch (e) {} }
      root.style.transition = "opacity .3s"; root.style.opacity = "0";
      setTimeout(function () { if (root.parentNode) root.parentNode.removeChild(root); }, 320);
    }
    function onKey(e) {
      if (e.key === "Escape") { e.stopPropagation(); finish(); }
      else if (e.key === "Enter" || e.key === "ArrowRight") { e.stopPropagation(); e.preventDefault(); next(); }
    }
    document.addEventListener("keydown", onKey, true);

    var curTarget = null;
    function targetFor(s) {
      var el = null;
      if (s.el) { try { el = s.el(); } catch (e) {} }
      if (!el && s.sels) el = find(s.sels, s.re);
      return visible(el) ? el : null;
    }
    function place() {
      var s = STEPS[idx], r = curTarget && visible(curTarget) ? curTarget.getBoundingClientRect() : null;
      var vw = window.innerWidth, vh = window.innerHeight, pw = pop.offsetWidth || 320, ph = pop.offsetHeight || 170, pad = 8;
      if (r) {
        spot.classList.remove("none");
        spot.style.left = Math.max(2, r.left - pad) + "px"; spot.style.top = Math.max(2, r.top - pad) + "px";
        spot.style.width = Math.min(vw - 4, r.width + pad * 2) + "px"; spot.style.height = Math.min(vh - 4, r.height + pad * 2) + "px";
        var below = r.bottom + pad + 14 + ph < vh;
        var left = Math.min(Math.max(12, r.left + r.width / 2 - pw / 2), vw - pw - 12);
        var top;
        if (r.height > vh * 0.6) { top = Math.max(12, vh - ph - 16); left = Math.min(Math.max(12, r.left - pw - 16), vw - pw - 12); if (r.left < pw + 28) left = Math.min(r.right + 16, vw - pw - 12); }
        else top = below ? r.bottom + pad + 14 : Math.max(12, r.top - pad - 14 - ph);
        pop.style.left = left + "px"; pop.style.top = top + "px";
      } else {
        spot.classList.add("none");
        spot.style.left = vw / 2 + "px"; spot.style.top = vh / 2 + "px";
        pop.style.left = Math.max(12, (vw - pw) / 2) + "px"; pop.style.top = Math.max(12, (vh - ph) / 2 - 20) + "px";
      }
    }
    function render() {
      var s = STEPS[idx];
      if (s.pre) { try { s.pre(); } catch (e) {} }
      pop.classList.add("swap");
      setTimeout(function () {
        curTarget = targetFor(s);
        clear(pop);
        pop.appendChild($("h3", "", s.t));
        pop.appendChild($("p", "", curTarget || !s.fallback ? s.d : s.fallback));
        var dots = $("div", "mww-dots");
        for (var i = 0; i < STEPS.length; i++) dots.appendChild($("i", i === idx ? "on" : ""));
        pop.appendChild(dots);
        var row = $("div", "mww-row");
        var skip = $("button", "mww-skip", s.last ? "" : "Skip"); skip.type = "button";
        skip.addEventListener("click", finish);
        var go = $("button", "mww-btn", s.last ? "Done" : (s.intro ? "Start tour" : "Continue")); go.type = "button";
        go.addEventListener("click", next);
        if (!s.last) row.appendChild(skip);
        row.appendChild(go);
        pop.appendChild(row);
        place();
        requestAnimationFrame(function () { place(); pop.classList.remove("swap"); });
        setTimeout(place, 120);
      }, s.wait || 160);
    }
    function next() {
      if (STEPS[idx].last) { finish(); return; }
      idx++;
      render();
    }
    render();
  }

  /* ---------- boot: show once, after the loading screen is gone ---------- */
  function ready(cb) {
    var tries = 0;
    (function poll() {
      var boot = document.getElementById("mw-boot-screen");
      if (!boot && document.body && document.body.classList.contains("mw-visible")) { setTimeout(cb, 700); return; }
      if (++tries > 240) { if (!boot) setTimeout(cb, 400); return; }
      setTimeout(poll, 250);
    })();
  }
  var seen = lsGet(LS_SEEN);
  window.minasonTour = { start: function () { startTour(); }, changelog: function () { showWelcome(false); }, version: VERSION };
  if (seen !== VERSION) {
    var first = !seen;
    ready(function () { showWelcome(first); });
  }
})();
