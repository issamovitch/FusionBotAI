/**
 * FusionBot embeddable widget.
 *
 *   <script src="https://your-app/widget.js" data-bot="PUBLIC_ID" async></script>
 *
 * The chat itself lives on its own page — /chatbot/PUBLIC_ID — which can be
 * opened directly. Here we only render a circular launcher and load that page
 * in an iframe the first time the widget is opened. Open/closed state is kept
 * in localStorage, per chatbot.
 *
 * The server enforces allowed domains; a blocked config request makes the
 * widget show nothing at all.
 */
(function () {
  "use strict";

  var script = document.currentScript;
  if (!script) {
    var all = document.querySelectorAll("script[data-bot]");
    script = all[all.length - 1];
  }
  if (!script) return;

  var botId = script.getAttribute("data-bot");
  if (!botId) {
    console.warn("[FusionBot] The widget script needs a data-bot attribute.");
    return;
  }
  if (window.__fusionbotWidgetLoaded) return;
  window.__fusionbotWidgetLoaded = true;

  var origin;
  try {
    origin = new URL(script.src, window.location.href).origin;
  } catch {
    origin = window.location.origin;
  }
  var pageOrigin = window.location.origin;

  var storageKey = "fusionbot:" + botId + ":open";
  var isOpen = false;
  try {
    isOpen = window.localStorage.getItem(storageKey) === "1";
  } catch {
    isOpen = false;
  }

  var VISITOR_KEY = "cb_vid";
  var YEAR_MS = 365 * 24 * 60 * 60 * 1000;

  function randomId() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === "function") {
        return window.crypto.randomUUID();
      }
    } catch {
      /* fall through */
    }
    return (
      "v" +
      Date.now().toString(36) +
      Math.random().toString(36).slice(2, 12)
    );
  }

  /** Visitor id from localStorage; regenerated after a year of inactivity. */
  function readVisitorId() {
    var raw = null;
    try {
      raw = window.localStorage.getItem(VISITOR_KEY);
    } catch {
      raw = null;
    }

    if (raw) {
      try {
        var saved = JSON.parse(raw);
        if (
          saved &&
          typeof saved.id === "string" &&
          typeof saved.t === "number" &&
          Date.now() - saved.t < YEAR_MS
        ) {
          try {
            window.localStorage.setItem(
              VISITOR_KEY,
              JSON.stringify({ id: saved.id, t: Date.now() }),
            );
          } catch {
            /* ignore */
          }
          return saved.id;
        }
      } catch {
        /* corrupted value: fall through and replace it */
      }
    }

    var id = randomId();
    try {
      window.localStorage.setItem(
        VISITOR_KEY,
        JSON.stringify({ id: id, t: Date.now() }),
      );
    } catch {
      /* storage blocked: the id still works for this page view */
    }
    return id;
  }

  var visitorId = readVisitorId();
  window.__fusionbotVisitorId = visitorId;

  function postVisit() {
    return fetch(
      origin + "/api/widget/" + encodeURIComponent(botId) + "/visit",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({
          visitorId: visitorId,
          channel: "web",
          embedOrigin: pageOrigin,
        }),
        keepalive: true,
      },
    )
      .then(function (response) {
        if (!response.ok) throw new Error("visit");
        return response.json();
      })
      .catch(function () {
        /* tracking must never break the widget */
      });
  }

  var CSS = [
    "#fb-widget{position:fixed;right:20px;bottom:20px;z-index:2147483000;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}",
    "#fb-widget.fb-left{right:auto;left:20px}",
    "#fb-widget *{box-sizing:border-box}",
    ".fb-launcher{position:relative;display:flex;align-items:center;justify-content:center;width:64px;height:64px;padding:0;border:0;border-radius:var(--fb-launcher-radius,999px);overflow:hidden;cursor:pointer;background:var(--fb-accent,#4f46e5);box-shadow:0 14px 34px -10px rgba(15,23,42,.45);opacity:0;transition:opacity .15s ease,transform .18s ease,box-shadow .18s ease}",
    "#fb-widget.fb-ready .fb-launcher{opacity:1}",
    ".fb-launcher:hover{transform:translateY(-2px);box-shadow:0 20px 40px -12px rgba(15,23,42,.5)}",
    ".fb-launcher:active{transform:translateY(0)}",
    ".fb-launcher:focus-visible{outline:3px solid rgba(255,255,255,.85);outline-offset:3px}",
    ".fb-launcher-icon{display:flex;align-items:center;justify-content:center;color:#fff}",
    ".fb-launcher-logo{position:absolute;inset:0;width:100%;height:100%;border-radius:var(--fb-launcher-radius,999px);object-fit:cover;pointer-events:none}",
    ".fb-greeting{position:absolute;right:0;bottom:76px;display:none;align-items:flex-start;gap:8px;width:max-content;max-width:min(260px,calc(100vw - 40px));padding:9px 8px 9px 10px;border-radius:var(--fb-bubble-radius,16px);background:var(--fb-panel-bg,#fff);color:var(--fb-panel-text,#18181b);border:1px solid var(--fb-panel-border,#e4e4e7);box-shadow:0 12px 30px -12px rgba(15,23,42,.35);font-size:13px;line-height:1.35;opacity:0;visibility:hidden;pointer-events:none;transform:translateY(6px);transition:opacity .18s ease,transform .18s ease,visibility .18s}",
    ".fb-greeting.fb-show{display:flex;opacity:1;visibility:visible;pointer-events:auto;transform:translateY(0)}",
    "#fb-widget.fb-left .fb-greeting{right:auto;left:0}",
    ".fb-greeting-open{display:flex;align-items:flex-start;gap:8px;flex:1;min-width:0;margin:0;padding:0;border:0;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}",
    ".fb-greeting-avatar{width:22px;height:22px;flex:0 0 22px;border-radius:999px;object-fit:cover;background:rgba(127,127,127,.12);box-shadow:0 0 0 1px var(--fb-panel-border,#e4e4e7)}",
    ".fb-greeting-text{flex:1;min-width:0;white-space:pre-wrap;overflow-wrap:break-word}",
    ".fb-greeting-open:hover .fb-greeting-text{text-decoration:underline}",
    ".fb-greeting-close{flex:0 0 auto;display:flex;align-items:center;justify-content:center;width:20px;height:20px;margin:-1px 0 0;padding:0;border:0;border-radius:999px;background:transparent;color:inherit;opacity:.55;cursor:pointer}",
    ".fb-greeting-close:hover{opacity:1;background:rgba(127,127,127,.15)}",
    ".fb-panel{position:absolute;right:0;bottom:84px;width:var(--fb-panel-w,400px);height:var(--fb-panel-h,620px);max-width:calc(100vw - 40px);max-height:calc(100vh - 130px);overflow:hidden;border-radius:var(--fb-panel-radius,18px);background:var(--fb-panel-bg,#fff);border:1px solid var(--fb-panel-border,#e4e4e7);box-shadow:0 28px 70px -24px rgba(15,23,42,.4);opacity:0;visibility:hidden;transform:translateY(14px) scale(.985);transition:opacity .18s ease,transform .18s ease,visibility .18s}",
    "#fb-widget.fb-left .fb-panel{right:auto;left:0}",
    ".fb-panel.fb-open{opacity:1;visibility:visible;transform:translateY(0) scale(1)}",
    ".fb-frame{display:block;width:100%;height:100%;border:0;background:var(--fb-panel-bg,#fff)}",
    "@media (max-width:520px){#fb-widget{right:16px;bottom:16px}#fb-widget.fb-left{right:auto;left:16px}.fb-panel{position:fixed;inset:0;width:auto;height:100%;max-width:none;max-height:none;border:0;border-radius:0}#fb-widget.fb-left .fb-panel{right:0;left:0}#fb-widget.fb-is-open .fb-launcher{display:none}.fb-greeting{bottom:84px;max-width:min(260px,calc(100vw - 32px))}}",
    "@media (prefers-reduced-motion:reduce){.fb-launcher,.fb-panel,.fb-greeting{transition:none}}",
  ].join("");

  var style = document.createElement("style");
  style.textContent = CSS;

  // Host-page rules extracted from the bot's custom CSS for `.fb-launcher`
  // and `.fb-greeting` only, scoped under `#fb-widget` by the server.
  var launcherStyle = document.createElement("style");

  var root = document.createElement("div");
  root.id = "fb-widget";
  root.innerHTML =
    '<section class="fb-panel" role="dialog" aria-label="Chat"></section>' +
    '<div class="fb-greeting" role="status" aria-live="polite">' +
    '<button class="fb-greeting-open" type="button">' +
    '<img class="fb-greeting-avatar" alt="" />' +
    '<span class="fb-greeting-text"></span>' +
    '</button>' +
    '<button class="fb-greeting-close" type="button" aria-label="Close greeting">' +
    '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" aria-hidden="true">' +
    '<path d="M6 6l12 12M18 6 6 18" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>' +
    "</svg>" +
    "</button>" +
    "</div>" +
    '<button class="fb-launcher" type="button" aria-label="Open chat" aria-expanded="false">' +
    '<span class="fb-launcher-icon" aria-hidden="true">' +
    '<svg width="28" height="28" viewBox="0 0 24 24" fill="none">' +
    '<path d="M4 5.5h16v11H9l-4 3v-3H4v-11Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/>' +
    '<path d="M8 9.5h8M8 12.5h5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/>' +
    "</svg>" +
    "</span>" +
    "</button>";

  var panel = root.querySelector(".fb-panel");
  var launcher = root.querySelector(".fb-launcher");
  var icon = root.querySelector(".fb-launcher-icon");
  var greetingEl = root.querySelector(".fb-greeting");
  var greetingOpen = root.querySelector(".fb-greeting-open");
  var greetingAvatar = root.querySelector(".fb-greeting-avatar");
  var greetingText = root.querySelector(".fb-greeting-text");
  var greetingClose = root.querySelector(".fb-greeting-close");
  var frame = null;

  var mounted = false;
  var blocked = false;
  var greetingConfig = null;
  var greetingTimer = null;
  var greetingShown = false;

  function mount() {
    if (mounted || blocked) return;
    var head = document.head || document.documentElement;
    head.appendChild(style);
    head.appendChild(launcherStyle);
    (document.body || document.documentElement).appendChild(root);
    mounted = true;
  }

  function blockWidget() {
    if (greetingTimer) {
      window.clearTimeout(greetingTimer);
      greetingTimer = null;
    }
    greetingEl.classList.remove("fb-show");
    if (root.parentNode) root.parentNode.removeChild(root);
    if (style.parentNode) style.parentNode.removeChild(style);
    if (launcherStyle.parentNode) launcherStyle.parentNode.removeChild(launcherStyle);
  }

  function hideGreeting() {
    greetingEl.classList.remove("fb-show");
  }

  function setOpen(open) {
    if (blocked) return;
    isOpen = open;
    root.classList.toggle("fb-is-open", open);
    panel.classList.toggle("fb-open", open);
    panel.setAttribute("aria-hidden", open ? "false" : "true");
    launcher.setAttribute("aria-expanded", open ? "true" : "false");
    if (open) hideGreeting();

    if (open && !frame) {
      frame = document.createElement("iframe");
      frame.className = "fb-frame";
      frame.title = "Chat";
      frame.setAttribute("allow", "clipboard-write");
      frame.src =
        origin +
        "/chatbot/" +
        encodeURIComponent(botId) +
        "?embed=1&vid=" +
        encodeURIComponent(visitorId) +
        "&host=" +
        encodeURIComponent(pageOrigin);
      panel.appendChild(frame);
    }

    try {
      window.localStorage.setItem(storageKey, open ? "1" : "0");
    } catch {
      /* storage can be blocked; the widget still works for this page view */
    }
  }

  function openWidget() {
    setOpen(true);
    // Re-read the theme so a Style tab save shows up without a page reload.
    void loadConfig();
    postVisit();
  }

  launcher.addEventListener("click", function () {
    if (blocked) return;
    if (isOpen) {
      setOpen(false);
    } else {
      openWidget();
    }
  });

  function todayKey() {
    var now = new Date();
    return (
      now.getFullYear() +
      "-" +
      String(now.getMonth() + 1).padStart(2, "0") +
      "-" +
      String(now.getDate()).padStart(2, "0")
    );
  }

  function greetingSeenKey() {
    return "fusionbot:" + botId + ":greeting";
  }

  function greetedToday() {
    try {
      return window.localStorage.getItem(greetingSeenKey()) === todayKey();
    } catch {
      return false;
    }
  }

  function markGreeted() {
    try {
      window.localStorage.setItem(greetingSeenKey(), todayKey());
    } catch {
      /* storage can be blocked; it simply shows again on the next page load */
    }
  }

  function pageMatchesRules(rules) {
    if (!Array.isArray(rules) || rules.length === 0) return true;
    var href = window.location.href;
    var path =
      window.location.pathname +
      window.location.search +
      window.location.hash;
    var pathname = window.location.pathname;
    function normalize(value) {
      var trimmed = String(value || "").replace(/\/+$/, "");
      return trimmed || "/";
    }
    return rules.some(function (rule) {
      if (!rule || typeof rule.value !== "string") return false;
      var value = rule.value.trim();
      if (!value) return false;
      if (rule.match === "equals") {
        return (
          href === value ||
          path === value ||
          pathname === value ||
          normalize(path) === normalize(value) ||
          normalize(pathname) === normalize(value)
        );
      }
      return (
        href.indexOf(value) !== -1 ||
        path.indexOf(value) !== -1 ||
        pathname.indexOf(value) !== -1
      );
    });
  }

  function scheduleGreeting(greeting) {
    greetingConfig = greeting || null;
    if (!greeting || greeting.enabled !== true) return;
    if (typeof greeting.message !== "string" || !greeting.message.trim()) {
      return;
    }
    if (blocked || greetingShown || isOpen || greetingTimer) return;
    if (greetedToday() || !pageMatchesRules(greeting.urlRules)) return;

    var delay = Number(greeting.delaySeconds);
    if (!isFinite(delay) || delay < 1) delay = 8;

    greetingTimer = window.setTimeout(function () {
      greetingTimer = null;
      if (blocked || isOpen || greetingShown || greetedToday()) return;
      if (
        !greetingConfig ||
        !pageMatchesRules(greetingConfig.urlRules)
      ) {
        return;
      }
      greetingText.textContent = greetingConfig.message.trim();
      greetingEl.classList.add("fb-show");
      greetingShown = true;
      markGreeted();
    }, delay * 1000);
  }

  greetingOpen.addEventListener("click", function () {
    if (blocked) return;
    hideGreeting();
    openWidget();
  });

  greetingClose.addEventListener("click", function (event) {
    event.stopPropagation();
    markGreeted();
    hideGreeting();
    if (mounted) launcher.focus();
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && isOpen) setOpen(false);
  });

  window.addEventListener("message", function (event) {
    if (event.origin !== origin) return;
    if (event.data && event.data.type === "fusionbot:close") {
      setOpen(false);
      if (mounted) launcher.focus();
    }
  });

  // The launcher stays invisible until we know which logo to show, so the
  // default icon never flashes before the chatbot's own logo.
  icon.parentNode.removeChild(icon);
  var logo = document.createElement("img");
  logo.className = "fb-launcher-logo";
  logo.alt = "";
  launcher.appendChild(logo);

  var DEFAULT_LOGO = origin + "/fusionbot-logo.svg";
  var revealed = false;

  function reveal() {
    if (revealed) return;
    revealed = true;
    root.classList.add("fb-ready");
  }

  function showLogo(src) {
    logo.onload = reveal;
    logo.onerror = function () {
      if (logo.src !== DEFAULT_LOGO) {
        logo.onerror = reveal;
        logo.src = DEFAULT_LOGO;
      } else {
        reveal();
      }
    };
    logo.src = src;
    if (logo.complete && logo.naturalWidth > 0) reveal();
  }

  var PANEL_SIZES = {
    compact: [340, 520],
    normal: [400, 620],
    large: [460, 720],
  };

  /** Applies the Style tab theme to the launcher, greeting and panel shell. */
  function applyTheme(bot) {
    var theme = (bot && bot.theme) || {};
    var accent = theme.color || (bot && bot.color) || "#4f46e5";
    root.style.setProperty("--fb-accent", accent);

    launcherStyle.textContent =
      typeof theme.launcherCss === "string" ? theme.launcherCss : "";

    root.classList.toggle(
      "fb-left",
      theme.launcherPosition === "left",
    );

    var rounded = theme.corners !== "square";
    root.style.setProperty(
      "--fb-panel-radius",
      rounded ? "18px" : "0px",
    );
    root.style.setProperty(
      "--fb-launcher-radius",
      rounded ? "999px" : "12px",
    );
    root.style.setProperty(
      "--fb-bubble-radius",
      rounded ? "16px" : "0px",
    );

    var size =
      PANEL_SIZES[theme.size] || PANEL_SIZES.normal;
    root.style.setProperty("--fb-panel-w", size[0] + "px");
    root.style.setProperty("--fb-panel-h", size[1] + "px");

    var dark = theme.mode === "dark";
    root.style.setProperty("--fb-panel-bg", dark ? "#18181b" : "#ffffff");
    root.style.setProperty("--fb-panel-text", dark ? "#f4f4f5" : "#18181b");
    root.style.setProperty(
      "--fb-panel-border",
      dark ? "#3f3f46" : "#e4e4e7",
    );

    var avatarSrc = (bot && bot.avatarUrl) || DEFAULT_LOGO;
    greetingAvatar.onerror = function () {
      greetingAvatar.onerror = null;
      greetingAvatar.src = DEFAULT_LOGO;
    };
    greetingAvatar.src =
      avatarSrc.charAt(0) === "/" ? origin + avatarSrc : avatarSrc;

    var src =
      theme.launcherIconUrl || (bot && bot.avatarUrl) || DEFAULT_LOGO;
    showLogo(src.charAt(0) === "/" ? origin + src : src);
  }

  function loadConfig() {
    var url =
      origin +
      "/api/widget/" +
      encodeURIComponent(botId) +
      "?embedOrigin=" +
      encodeURIComponent(pageOrigin) +
      "&_=" +
      Date.now();
    return fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      cache: "no-store",
    })
      .then(function (response) {
        if (response.status === 403 || response.status === 404) {
          var blockedError = new Error("blocked");
          blockedError.blocked = true;
          throw blockedError;
        }
        if (!response.ok) throw new Error("config");
        return response.json();
      })
      .then(function (data) {
        if (blocked) return false;
        mount();
        applyTheme(data && data.bot);
        scheduleGreeting(data && data.bot && data.bot.greeting);
        return true;
      })
      .catch(function (error) {
        if (error && error.blocked) {
          blocked = true;
          blockWidget();
          return false;
        }
        if (blocked) return false;
        console.warn("[FusionBot] Could not load the chatbot config.");
        mount();
        showLogo(DEFAULT_LOGO);
        return false;
      });
  }

  loadConfig().then(function () {
    if (blocked) return;
    postVisit();
    if (isOpen) {
      // Restore the previous state, but do not override a user who closed it.
      setOpen(true);
    }
  });

  // Never leave the launcher hidden if the config request hangs.
  window.setTimeout(function () {
    if (!blocked && mounted && !revealed) showLogo(logo.src || DEFAULT_LOGO);
  }, 2000);
})();
