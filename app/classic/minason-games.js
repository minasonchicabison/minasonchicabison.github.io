(function () {
  "use strict";

  if (window.__mwGamesInstalled) return;
  window.__mwGamesInstalled = true;

  const API = "https://www.gamearter.com/api/v1/catalog";
  const PAGE_SIZE = 60;
  const LUMIN_PAGE_SIZE = 60;
  const LUMIN_SCRIPT_URLS = [
    "https://cdn.jsdelivr.net/gh/luminsdk/script@latest/lumin.min.js",
    "https://cdn.jsdelivr.net/gh/luminsdk/script@main/lumin.min.js"
  ];
  let luminScriptPromise = null;
  let luminInitPromise = null;
  const luminImageCache = new Map();
  const CATEGORIES = [
    { key: "casual", label: "Casual" },
    { key: "puzzle", label: "Puzzle" },
    { key: "racing", label: "Racing" },
    { key: "sports", label: "Sports" },
    { key: "sport", label: "Sports" },
    { key: "arcade", label: "Arcade" },
    { key: "simulation", label: "Simulation" },
    { key: "simulator", label: "Simulation" },
    { key: "educational", label: "Learning" },
    { key: "education", label: "Learning" },
    { key: "kids", label: "Kids" },
    { key: "music", label: "Music" },
    { key: "drawing", label: "Drawing" },
    { key: "cooking", label: "Cooking" },
    { key: "board", label: "Board" },
    { key: "logic", label: "Logic" },
    { key: "match3", label: "Match 3" },
    { key: "idle", label: "Idle" },
    { key: "clicker", label: "Clicker" },
    { key: "hypercasual", label: "Casual" }
  ];

  function normalize(value) {
    return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  }

  const SAFE_CATEGORIES = new Set(CATEGORIES.map(function (item) {
    return normalize(item.key);
  }));
  const BLOCKED_TEXT = /\b(shoot|shooter|shooting|gun|guns|weapon|weapons|war|battle|combat|fight|fighter|fighting|horror|terror|murder|casino|gambling|betting|poker|roulette|blackjack|slots|drug|drugs)\b/i;

  function getCategories(game) {
    const source = Array.isArray(game.categories) ? game.categories : [];
    const result = [];
    source.forEach(function (raw) {
      const key = normalize(raw);
      const match = CATEGORIES.find(function (item) {
        return normalize(item.key) === key;
      });
      if (match && !result.some(function (item) { return item.key === match.key; })) {
        result.push(match);
      }
    });
    return result;
  }

  function isSuitableGame(game) {
    if (!game || typeof game.slug !== "string" || !/^[a-z0-9-]+$/i.test(game.slug)) {
      return false;
    }

    const categories = Array.isArray(game.categories) ? game.categories : [];
    const genres = Array.isArray(game.genres) ? game.genres : [];
    const tags = Array.isArray(game.tags) ? game.tags : [];
    const metadata = categories.concat(genres).map(normalize);
    const allMetadata = metadata.concat(tags.map(normalize));

    if (!allMetadata.some(function (key) { return SAFE_CATEGORIES.has(key); })) {
      return false;
    }
    if (allMetadata.some(function (key) {
      return /action|adventure|combat|shoot|weapon|war|battle|casino|gambl|horror|fight/.test(key);
    })) {
      return false;
    }

    const searchableText = [game.name, game.description]
      .concat(categories, genres, tags)
      .join(" ");
    if (BLOCKED_TEXT.test(searchableText)) return false;

    if (window.matchMedia && window.matchMedia("(pointer: coarse)").matches &&
        game.platforms && game.platforms.mobile === false) {
      return false;
    }
    return true;
  }

  function trustedImageUrl(value) {
    try {
      const url = new URL(value, window.location.href);
      if (url.protocol === "blob:") return url.href;
      if (url.protocol !== "https:" || !/(^|\\.)gamearter\\.com$/i.test(url.hostname)) return "";
      return url.href;
    } catch (error) {
      return "";
    }
  }

  function loadLuminSDK() {
    if (window.Lumin && typeof window.Lumin.init === "function") return Promise.resolve(window.Lumin);
    if (luminScriptPromise) return luminScriptPromise;

    luminScriptPromise = (async function () {
      let lastError = null;
      for (const scriptUrl of LUMIN_SCRIPT_URLS) {
        try {
          await new Promise(function (resolve, reject) {
            const script = document.createElement("script");
            let settled = false;
            const timeout = window.setTimeout(function () {
              if (settled) return;
              settled = true;
              reject(new Error("LuminSDK script timed out"));
            }, 18000);
            script.async = true;
            script.src = scriptUrl;
            script.onload = function () {
              if (settled) return;
              settled = true;
              window.clearTimeout(timeout);
              if (window.Lumin && typeof window.Lumin.init === "function") resolve();
              else reject(new Error("LuminSDK did not expose its API"));
            };
            script.onerror = function () {
              if (settled) return;
              settled = true;
              window.clearTimeout(timeout);
              reject(new Error("LuminSDK script could not be loaded"));
            };
            (document.head || document.documentElement).appendChild(script);
          });
          return window.Lumin;
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError || new Error("LuminSDK could not be loaded");
    })().catch(function (error) {
      luminScriptPromise = null;
      throw error;
    });

    return luminScriptPromise;
  }

  async function ensureLuminReady() {
    const sdk = await loadLuminSDK();
    if (!luminInitPromise) {
      const initPromise = Promise.resolve(sdk.init({ headless: true }));
      const timeoutPromise = new Promise(function (_, reject) {
        window.setTimeout(function () {
          reject(new Error("LuminSDK connection timed out"));
        }, 30000);
      });
      luminInitPromise = Promise.race([initPromise, timeoutPromise]).then(function () {
        return sdk;
      }).catch(function (error) {
        luminInitPromise = null;
        throw error;
      });
    }
    return luminInitPromise;
  }

  function mapLuminGame(entry) {
    if (!entry || entry.id == null || !entry.name) return null;
    const sdkId = String(entry.id);
    const slugPart = sdkId.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
    if (!slugPart) return null;
    const category = typeof entry.category === "string" ? entry.category.trim() : "";
    const game = {
      slug: "lumin-" + slugPart,
      name: String(entry.name).trim(),
      categories: category ? [category] : [],
      genres: category ? [category] : [],
      tags: [],
      image_token: typeof entry.image_token === "string" ? entry.image_token : "",
      sourceType: "lumin",
      sdkId: sdkId
    };
    return isSuitableGame(game) ? game : null;
  }

  function mergeLuminGames(entries) {
    const knownIds = new Set(state.games.filter(function (game) {
      return game.sourceType === "lumin";
    }).map(function (game) { return String(game.sdkId); }));
    const knownNames = new Set(state.games.map(function (game) { return normalize(game.name); }));
    let added = 0;

    (Array.isArray(entries) ? entries : []).forEach(function (entry) {
      const game = mapLuminGame(entry);
      if (!game || knownIds.has(game.sdkId) || knownNames.has(normalize(game.name))) return;
      state.games.push(game);
      knownIds.add(game.sdkId);
      knownNames.add(normalize(game.name));
      added++;
    });

    return added;
  }

  function resolveLuminImage(token) {
    if (!token || !window.Lumin || typeof window.Lumin.getImageUrl !== "function") return Promise.resolve("");
    if (!luminImageCache.has(token)) {
      luminImageCache.set(token, Promise.resolve(window.Lumin.getImageUrl(token)).catch(function () {
        return "";
      }));
    }
    return luminImageCache.get(token);
  }

  const state = {
    games: [],
    offset: 0,
    total: 0,
    hasMore: true,
    loading: false,
    loaded: false,
    error: "",
    source: "lumin",
    search: "",
    category: ""
  };

  const panel = document.createElement("div");
  panel.id = "mw-games-panel";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  panel.setAttribute("aria-label", "Minason Games");
  panel.setAttribute("aria-hidden", "true");
  panel.innerHTML =
    '<div class="mw-games-shell">' +
      '<header class="mw-games-header">' +
        '<div class="mw-games-brand">' +
          '<div class="mw-games-eyebrow">MINASON PLAY</div>' +
          '<h2>Games</h2>' +
          '<p>Browse and play games without leaving Minason.</p>' +
        '</div>' +
        '<button class="mw-games-close" type="button" data-action="close" aria-label="Close games">×</button>' +
      '</header>' +
      '<section class="mw-games-browser">' +
        '<div class="mw-games-tools">' +
          '<input class="mw-games-search" type="search" placeholder="Search games..." aria-label="Search games" autocomplete="off" />' +
          '<select class="mw-games-category" aria-label="Filter games by category">' +
            '<option value="">All categories</option>' +
          '</select>' +
        '</div>' +
        '<div class="mw-games-status" role="status" aria-live="polite">Loading games...</div>' +
        '<div class="mw-games-grid" role="list"></div>' +
        '<button class="mw-games-more" type="button" data-action="more">Load more games</button>' +
        '<div class="mw-games-note">Games are provided by GameArter and run on its servers. The game provider may display its own ads.</div>' +
      '</section>' +
      '<section class="mw-games-player" hidden>' +
        '<div class="mw-games-player-head">' +
          '<button class="mw-games-back" type="button" data-action="back">← All games</button>' +
          '<div class="mw-games-current-title"></div>' +
          '<button class="mw-games-close mw-games-player-close" type="button" data-action="close" aria-label="Close games">×</button>' +
        '</div>' +
        '<div class="mw-games-frame-wrap">' +
          '<iframe class="mw-games-frame" title="Game player" allow="autoplay; fullscreen; gamepad" allowfullscreen loading="lazy" referrerpolicy="strict-origin-when-cross-origin"></iframe>' +
        '</div>' +
      '</section>' +
    '</div>';

  const style = document.createElement("style");
  style.id = "mw-games-styles";
  style.textContent = "\n    #mw-tabs { flex: 1 1 auto !important; width: auto !important; min-width: 0 !important; }\n    #mw-games-toggle {\n      appearance: none; -webkit-appearance: none; flex: 0 0 auto; display: inline-flex;\n      align-items: center; justify-content: center; gap: 7px; height: 30px; margin: 0 5px 0 4px;\n      padding: 0 13px; border: 1px solid var(--mw-line, rgba(255,255,255,.12));\n      border-radius: 999px; color: var(--mw-fg, #f4f2ff);\n      background: linear-gradient(180deg, color-mix(in srgb, var(--mw-accent, #8f7cff) 20%, transparent), var(--mw-glass, rgba(255,255,255,.06)));\n      box-shadow: inset 0 1px 0 rgba(255,255,255,.12); cursor: pointer;\n      font: 700 11px/1 var(--mw-font, Manrope, system-ui, sans-serif); white-space: nowrap;\n      transition: transform .2s ease, border-color .2s ease, background .2s ease;\n    }\n    #mw-games-toggle:hover { border-color: var(--mw-accent, #8f7cff); }\n    #mw-games-toggle:active { transform: scale(.96); }\n    #mw-games-toggle .mw-games-icon { font-size: 14px; line-height: 1; }\n    #mw-games-panel, #mw-games-panel * { box-sizing: border-box; }\n    #mw-games-panel {\n      position: fixed !important; inset: 0 !important; z-index: 2147483000 !important;\n      display: none; align-items: center; justify-content: center;\n      padding: max(12px, env(safe-area-inset-top)) max(12px, env(safe-area-inset-right))\n        max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));\n      overflow: hidden; color: var(--mw-fg, #f2f1ff);\n      background: rgba(5,6,14,.82); -webkit-backdrop-filter: blur(18px) saturate(145%);\n      backdrop-filter: blur(18px) saturate(145%);\n      font-family: var(--mw-font, Manrope, system-ui, sans-serif);\n    }\n    #mw-games-panel.is-open { display: flex; }\n    #mw-games-panel [hidden] { display: none !important; }\n    .mw-games-shell {\n      width: 100%; max-width: 1480px; height: 100%; max-height: 100%;\n      display: flex; flex-direction: column; overflow: hidden;\n      border: 1px solid rgba(255,255,255,.13); border-radius: 23px;\n      background: linear-gradient(145deg, rgba(23,23,39,.98), rgba(9,10,19,.99));\n      box-shadow: 0 24px 90px rgba(0,0,0,.55), inset 0 1px 0 rgba(255,255,255,.1);\n    }\n    .mw-games-header {\n      flex: 0 0 auto; display: flex; align-items: center; justify-content: space-between;\n      gap: 15px; padding: 22px 25px 16px; border-bottom: 1px solid rgba(255,255,255,.08);\n      background: linear-gradient(100deg, color-mix(in srgb, var(--mw-accent, #8f7cff) 15%, transparent), transparent 72%);\n    }\n    .mw-games-eyebrow { color: var(--mw-accent, #a99cff); font-size: 9px; font-weight: 800; letter-spacing: .2em; }\n    .mw-games-brand h2 { margin: 5px 0 2px; color: #fff; font-size: 25px; line-height: 1.15; font-weight: 800; }\n    .mw-games-brand p { margin: 0; color: rgba(230,229,246,.62); font-size: 11px; }\n    .mw-games-close {\n      flex: 0 0 auto; width: 36px; height: 36px; display: grid; place-items: center;\n      padding: 0; border: 1px solid rgba(255,255,255,.12); border-radius: 50%;\n      color: #fff; background: rgba(255,255,255,.07); cursor: pointer; font-size: 23px; line-height: 1;\n    }\n    .mw-games-close:hover { background: rgba(255,255,255,.15); }\n    .mw-games-browser { flex: 1; min-height: 0; display: flex; flex-direction: column; padding: 15px 20px 12px; }\n    .mw-games-tools { flex: 0 0 auto; display: flex; gap: 9px; margin-bottom: 12px; }\n    .mw-games-search, .mw-games-category {\n      min-width: 0; height: 40px; border: 1px solid rgba(255,255,255,.13) !important;\n      border-radius: 12px !important; padding: 0 13px !important; outline: none !important;\n      color: #f7f6ff !important; background: rgba(255,255,255,.065) !important;\n      font: 600 12px var(--mw-font, Manrope, system-ui, sans-serif) !important;\n    }\n    .mw-games-search { flex: 1; }\n    .mw-games-category { flex: 0 0 170px; }\n    .mw-games-search::placeholder { color: rgba(230,229,246,.4); }\n    .mw-games-search:focus, .mw-games-category:focus { border-color: var(--mw-accent, #8f7cff) !important; }\n    .mw-games-category option { color: #111; background: #fff; }\n    .mw-games-status { flex: 0 0 auto; min-height: 20px; margin: 0 2px 8px; color: rgba(225,224,243,.62); font-size: 11px; }\n    .mw-games-grid {\n      flex: 1 1 auto; min-height: 0; overflow: auto; overscroll-behavior: contain;\n      display: grid; align-content: start; grid-template-columns: repeat(auto-fill, minmax(165px, 1fr));\n      gap: 12px; padding: 1px 3px 12px 1px; scrollbar-width: thin;\n      scrollbar-color: rgba(255,255,255,.2) transparent;\n    }\n    .mw-game-card {\n      appearance: none; -webkit-appearance: none; min-width: 0; display: flex; flex-direction: column;\n      overflow: hidden; padding: 0 !important; text-align: left; cursor: pointer;\n      border: 1px solid rgba(255,255,255,.1) !important; border-radius: 14px !important;\n      color: #f8f7ff !important; background: rgba(255,255,255,.055) !important;\n      box-shadow: inset 0 1px 0 rgba(255,255,255,.06);\n      transition: transform .2s ease, border-color .2s ease, background .2s ease;\n    }\n    .mw-game-card:hover { transform: translateY(-2px); border-color: color-mix(in srgb, var(--mw-accent, #8f7cff) 65%, transparent) !important; background: rgba(255,255,255,.09) !important; }\n    .mw-game-cover { width: 100%; aspect-ratio: 4 / 3; overflow: hidden; display: grid; place-items: center; background: linear-gradient(135deg, rgba(143,124,255,.2), rgba(75,65,130,.12)); }\n    .mw-game-cover img { width: 100%; height: 100%; display: block; object-fit: cover; }\n    .mw-game-placeholder { color: rgba(255,255,255,.75); font-size: 29px; }\n    .mw-game-meta { display: flex; flex-direction: column; gap: 5px; min-width: 0; padding: 9px 10px 11px; }\n    .mw-game-name { color: #f6f5ff; font-size: 11px; line-height: 1.35; font-weight: 800; overflow-wrap: anywhere; }\n    .mw-game-category { align-self: flex-start; color: var(--mw-accent, #b4a8ff) !important; font-size: 9px; font-weight: 700; }\n    .mw-games-more {\n      flex: 0 0 auto; align-self: center; margin: 10px auto 8px; padding: 10px 18px !important;\n      border: 1px solid rgba(255,255,255,.15) !important; border-radius: 999px !important;\n      color: #fff !important; background: rgba(255,255,255,.08) !important;\n      font: 700 11px var(--mw-font, Manrope, system-ui, sans-serif) !important; cursor: pointer;\n    }\n    .mw-games-more:hover:not(:disabled) { border-color: var(--mw-accent, #8f7cff) !important; }\n    .mw-games-more:disabled { opacity: .55; cursor: wait; }\n    .mw-games-note { flex: 0 0 auto; margin: 3px 2px 0; color: rgba(220,219,239,.4); font-size: 9px; text-align: center; }\n    .mw-games-player { flex: 1; min-height: 0; display: flex; flex-direction: column; }\n    .mw-games-player-head {\n      flex: 0 0 auto; min-height: 52px; display: flex; align-items: center; gap: 12px;\n      padding: 7px 15px; border-bottom: 1px solid rgba(255,255,255,.08);\n    }\n    .mw-games-back {\n      flex: 0 0 auto; padding: 8px 13px !important; border: 1px solid rgba(255,255,255,.12) !important;\n      border-radius: 999px !important; color: #fff !important; background: rgba(255,255,255,.07) !important;\n      font: 700 10px var(--mw-font, Manrope, system-ui, sans-serif) !important; cursor: pointer;\n    }\n    .mw-games-current-title { flex: 1; min-width: 0; color: #fff; font-size: 12px; font-weight: 800; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }\n    .mw-games-player-close { width: 32px; height: 32px; }\n    .mw-games-frame-wrap { flex: 1; min-height: 0; background: #000; }\n    .mw-games-frame { display: block; width: 100%; height: 100%; min-height: 300px; border: 0; background: #000; }\n    @media (max-width: 700px) {\n      #mw-games-toggle { height: 29px; padding: 0 10px; margin-right: 4px; gap: 5px; font-size: 10px; }\n      .mw-games-shell { border-radius: 17px; }\n      .mw-games-header { padding: 16px 16px 12px; }\n      .mw-games-brand h2 { font-size: 21px; }\n      .mw-games-browser { padding: 12px 10px 9px; }\n      .mw-games-tools { gap: 7px; }\n      .mw-games-category { flex-basis: 122px; padding: 0 8px !important; font-size: 10px !important; }\n      .mw-games-grid { grid-template-columns: repeat(auto-fill, minmax(128px, 1fr)); gap: 8px; }\n      .mw-game-meta { padding: 8px; }\n      .mw-game-name { font-size: 10px; }\n      .mw-games-note { line-height: 1.35; }\n      .mw-games-player-head { padding: 6px 9px; gap: 7px; }\n      .mw-games-back { padding: 7px 10px !important; font-size: 9px !important; }\n    }\n    @media (max-width: 420px) {\n      .mw-games-tools { flex-direction: column; }\n      .mw-games-category { flex-basis: 38px; width: 100%; }\n      .mw-games-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }\n    }\n  ";
  document.head.appendChild(style);
  document.body.appendChild(panel);

  const browserView = panel.querySelector(".mw-games-browser");
  const playerView = panel.querySelector(".mw-games-player");
  const searchInput = panel.querySelector(".mw-games-search");
  const categorySelect = panel.querySelector(".mw-games-category");
  const grid = panel.querySelector(".mw-games-grid");
  const status = panel.querySelector(".mw-games-status");
  const moreButton = panel.querySelector(".mw-games-more");
  const frame = panel.querySelector(".mw-games-frame");
  const currentTitle = panel.querySelector(".mw-games-current-title");

  CATEGORIES.forEach(function (category) {
    const key = normalize(category.key);
    if (categorySelect.querySelector('option[value="' + key + '"]')) return;
    const option = document.createElement("option");
    option.value = key;
    option.textContent = category.label;
    categorySelect.appendChild(option);
  });

  function visibleGames() {
    const query = state.search.trim().toLowerCase();
    return state.games.filter(function (game) {
      const categories = getCategories(game);
      const categoryMatch = !state.category || categories.some(function (item) {
        return normalize(item.key) === state.category;
      });
      if (!categoryMatch) return false;
      if (!query) return true;
      const text = String(game.name || "") + " " + categories.map(function (item) {
        return item.label;
      }).join(" ");
      return text.toLowerCase().indexOf(query) !== -1;
    });
  }

  function makeCard(game) {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "mw-game-card";
    card.setAttribute("role", "listitem");
    const cover = document.createElement("div");
    cover.className = "mw-game-cover";
    const fallback = document.createElement("span");
    fallback.className = "mw-game-placeholder";
    fallback.textContent = "🎮";
    cover.appendChild(fallback);

    const img = document.createElement("img");
    img.alt = "";
    img.loading = "lazy";
    img.referrerPolicy = "no-referrer";
    img.addEventListener("load", function () { fallback.hidden = true; }, { once: true });
    img.addEventListener("error", function () {
      img.remove();
      fallback.hidden = false;
    }, { once: true });

    function attachImage(value) {
      const imageUrl = trustedImageUrl(value);
      if (imageUrl) img.src = imageUrl;
    }

    if (game.sourceType === "lumin" && game.image_token) {
      resolveLuminImage(game.image_token).then(attachImage);
    } else if (game.thumbnail) {
      attachImage(game.thumbnail);
    }
    cover.appendChild(img);

    const meta = document.createElement("span");
    meta.className = "mw-game-meta";
    const name = document.createElement("span");
    name.className = "mw-game-name";
    name.textContent = String(game.name || "Untitled game");
    const category = document.createElement("span");
    category.className = "mw-game-category";
    category.textContent = getCategories(game)[0]?.label || "Game";
    meta.appendChild(name);
    meta.appendChild(category);
    card.appendChild(cover);
    card.appendChild(meta);
    card.addEventListener("click", function () { playGame(game); });
    return card;
  }

  function render() {
    const games = visibleGames();
    grid.replaceChildren();
    games.forEach(function (game) {
      grid.appendChild(makeCard(game));
    });

    if (state.error) {
      status.textContent = state.error;
    } else if (state.loading && state.games.length === 0) {
      status.textContent = "Loading games...";
    } else if (!games.length) {
      status.textContent = state.games.length
        ? "No games match that search. Load another page to keep looking."
        : "No games are available right now.";
    } else {
      status.textContent = "Showing " + games.length + " games" +
        (state.source === "lumin" ? " from LuminSDK." : " from the backup catalog.");
    }

    moreButton.hidden = !state.hasMore && !state.error;
    moreButton.disabled = state.loading;
    moreButton.textContent = state.loading
      ? "Loading..."
      : (state.error ? "Try again" : "Load more games");
  }

  async function loadPage() {
    if (state.loading || (!state.hasMore && !state.error)) return;
    state.loading = true;
    state.error = "";
    render();

    const requestedOffset = state.offset;
    const requestedPage = Math.floor(requestedOffset / LUMIN_PAGE_SIZE) + 1;
    try {
      const sdk = await ensureLuminReady();
      const payload = await sdk.getGames({ page: requestedPage, limit: LUMIN_PAGE_SIZE });
      if (!payload || !Array.isArray(payload.games)) {
        throw new Error("LuminSDK returned an unexpected catalog response");
      }

      mergeLuminGames(payload.games);
      state.total = Number(payload.total) || state.total;
      state.offset = requestedPage * LUMIN_PAGE_SIZE;
      state.hasMore = requestedPage < (Number(payload.pages) || requestedPage);
      state.source = "lumin";
      state.loaded = true;
      if (!state.games.length && state.hasMore) {
        state.loading = false;
        render();
        return loadPage();
      }
      if (!state.games.length) throw new Error("No games passed Minason's content filters");
    } catch (luminError) {
      try {
        const response = await fetch(API + "/games?limit=" + PAGE_SIZE + "&offset=" + requestedOffset, {
          method: "GET",
          mode: "cors",
          credentials: "omit",
          headers: { Accept: "application/json" }
        });
        if (!response.ok) throw new Error("Backup catalog request failed (" + response.status + ").");
        const payload = await response.json();
        if (!payload || !Array.isArray(payload.games)) throw new Error("The backup catalog returned an unexpected response.");

        const incoming = payload.games;
        const known = new Set(state.games.map(function (game) { return game.slug; }));
        incoming.forEach(function (game) {
          if (isSuitableGame(game) && !known.has(game.slug)) {
            state.games.push(game);
            known.add(game.slug);
          }
        });

        if (Number.isFinite(Number(payload.total))) state.total = Number(payload.total);
        if (typeof payload.next_offset === "number") {
          state.offset = payload.next_offset;
          state.hasMore = payload.next_offset < state.total;
        } else if (payload.next_offset === null) {
          state.offset = requestedOffset + incoming.length;
          state.hasMore = false;
        } else {
          state.offset = requestedOffset + incoming.length;
          state.hasMore = state.offset < state.total && incoming.length > 0;
        }
        state.source = "backup";
        state.loaded = true;
        state.error = "LuminSDK is temporarily unavailable. Showing the backup catalog.";
      } catch (backupError) {
        state.error = "The game catalog couldn't connect. Check your connection and try again.";
      }
    } finally {
      state.loading = false;
      render();
    }
  }

  async function playGame(game) {
    if (!game || !/^[a-z0-9-]+$/i.test(String(game.slug || ""))) return;
    currentTitle.textContent = String(game.name || "Game");
    frame.title = String(game.name || "Game");
    browserView.hidden = true;
    playerView.hidden = false;

    if (game.sourceType === "lumin" && game.sdkId) {
      frame.src = "about:blank";
      try {
        const sdk = await ensureLuminReady();
        const launch = await sdk.getGameUrl(String(game.sdkId));
        const gameUrl = new URL(String(launch && launch.url || ""));
        if (gameUrl.protocol !== "https:") throw new Error("Invalid game URL");
        frame.src = gameUrl.href;
      } catch (error) {
        status.textContent = "This game couldn't be opened. Try another game.";
        backToCatalog();
      }
      return;
    }

    frame.src = "https://www.gamearter.com/game/" + encodeURIComponent(game.slug) + "/";
  }

  function backToCatalog() {
    frame.src = "about:blank";
    playerView.hidden = true;
    browserView.hidden = false;
  }

  function closePanel() {
    panel.classList.remove("is-open");
    panel.setAttribute("aria-hidden", "true");
    backToCatalog();
    const toggle = document.getElementById("mw-games-toggle");
    if (toggle) toggle.focus();
  }

  function openPanel() {
    panel.classList.add("is-open");
    panel.setAttribute("aria-hidden", "false");
    if (!state.loaded && !state.loading) loadPage();
    window.setTimeout(function () { searchInput.focus(); }, 40);
  }

  panel.querySelectorAll('[data-action="close"]').forEach(function (button) {
    button.addEventListener("click", closePanel);
  });
  panel.querySelector('[data-action="back"]').addEventListener("click", backToCatalog);
  moreButton.addEventListener("click", loadPage);
  searchInput.addEventListener("input", function () {
    state.search = searchInput.value;
    render();
  });
  categorySelect.addEventListener("change", function () {
    state.category = categorySelect.value;
    render();
  });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && panel.classList.contains("is-open")) closePanel();
  });

  function mountButton() {
    const tabs = document.getElementById("mw-tabs");
    if (!tabs || !tabs.parentElement) return false;
    if (document.getElementById("mw-games-toggle")) return true;

    const button = document.createElement("button");
    button.type = "button";
    button.id = "mw-games-toggle";
    button.setAttribute("aria-haspopup", "dialog");
    button.setAttribute("aria-label", "Open Minason Games");
    button.innerHTML = '<span class="mw-games-icon">🎮</span><span>Games</span>';
    button.addEventListener("click", openPanel);
    tabs.parentElement.appendChild(button);
    return true;
  }

  if (!mountButton()) {
    const observer = new MutationObserver(function () {
      if (mountButton()) observer.disconnect();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
})();