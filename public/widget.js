/**
 * FusionBot embeddable widget.
 *
 *   <script src="https://your-app/widget.js" data-bot="PUBLIC_ID" async></script>
 *
 * The chat itself lives on its own page — /chatbot/PUBLIC_ID — which can be
 * opened directly. Here we only render a circular launcher and load that page
 * in an iframe the first time the widget is opened. Open/closed state is kept
 * in localStorage, per chatbot.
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
          // Refresh the timestamp: the year only counts from the last visit.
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
  // Exposed so future chat requests can send the same visitorId.
  window.__fusionbotVisitorId = visitorId;

  function postVisit() {
    return fetch(
      origin + "/api/widget/" + encodeURIComponent(botId) + "/visit",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ visitorId: visitorId, channel: "web" }),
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
    ".fb-panel{position:absolute;right:0;bottom:84px;width:var(--fb-panel-w,400px);height:var(--fb-panel-h,620px);max-width:calc(100vw - 40px);max-height:calc(100vh - 130px);overflow:hidden;border-radius:var(--fb-panel-radius,18px);background:var(--fb-panel-bg,#fff);border:1px solid var(--fb-panel-border,#e4e4e7);box-shadow:0 28px 70px -24px rgba(15,23,42,.4);opacity:0;visibility:hidden;transform:translateY(14px) scale(.985);transition:opacity .18s ease,transform .18s ease,visibility .18s}",
    "#fb-widget.fb-left .fb-panel{right:auto;left:0}",
    ".fb-panel.fb-open{opacity:1;visibility:visible;transform:translateY(0) scale(1)}",
    ".fb-frame{display:block;width:100%;height:100%;border:0;background:var(--fb-panel-bg,#fff)}",
    "@media (max-width:520px){#fb-widget{right:16px;bottom:16px}#fb-widget.fb-left{right:auto;left:16px}.fb-panel{position:fixed;inset:0;width:auto;height:100%;max-width:none;max-height:none;border:0;border-radius:0}#fb-widget.fb-left .fb-panel{right:0;left:0}#fb-widget.fb-is-open .fb-launcher{display:none}}",
    "@media (prefers-reduced-motion:reduce){.fb-launcher,.fb-panel{transition:none}}",
  ].join("");

  var style = document.createElement("style");
  style.textContent = CSS;

  // Host-page rules extracted from the bot's custom CSS for `.fb-launcher`
  // only, already scoped under `#fb-widget` by the server. Kept in a separate
  // style element appended after the base styles so custom rules win.
  var launcherStyle = document.createElement("style");

  var root = document.createElement("div");
  root.id = "fb-widget";
  root.innerHTML =
    '<section class="fb-panel" role="dialog" aria-label="Chat"></section>' +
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
  var frame = null;

  function setOpen(open) {
    isOpen = open;
    root.classList.toggle("fb-is-open", open);
    panel.classList.toggle("fb-open", open);
    panel.setAttribute("aria-hidden", open ? "false" : "true");
    launcher.setAttribute("aria-expanded", open ? "true" : "false");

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
        encodeURIComponent(visitorId);
      panel.appendChild(frame);
    }

    try {
      window.localStorage.setItem(storageKey, open ? "1" : "0");
    } catch {
      /* storage can be blocked; the widget still works for this page view */
    }
  }

  launcher.addEventListener("click", function () {
    var willOpen = !isOpen;
    setOpen(willOpen);
    if (willOpen) {
      // Re-read the theme so a Style tab save shows up without a page reload.
      loadConfig();
      postVisit();
    }
  });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape" && isOpen) setOpen(false);
  });

  window.addEventListener("message", function (event) {
    if (event.origin !== origin) return;
    if (event.data && event.data.type === "fusionbot:close") {
      setOpen(false);
      launcher.focus();
    }
  });

  var head = document.head || document.documentElement;
  head.appendChild(style);
  head.appendChild(launcherStyle);
  (document.body || document.documentElement).appendChild(root);
  panel.setAttribute("aria-hidden", isOpen ? "false" : "true");

  postVisit();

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

  /** Applies the Style tab theme to the launcher and panel shell. */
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

    var size =
      PANEL_SIZES[theme.size] || PANEL_SIZES.normal;
    root.style.setProperty("--fb-panel-w", size[0] + "px");
    root.style.setProperty("--fb-panel-h", size[1] + "px");

    var dark = theme.mode === "dark";
    root.style.setProperty("--fb-panel-bg", dark ? "#18181b" : "#ffffff");
    root.style.setProperty(
      "--fb-panel-border",
      dark ? "#3f3f46" : "#e4e4e7",
    );

    var src =
      theme.launcherIconUrl || (bot && bot.avatarUrl) || DEFAULT_LOGO;
    showLogo(src.charAt(0) === "/" ? origin + src : src);
  }

  function loadConfig() {
    fetch(
      origin +
        "/api/widget/" +
        encodeURIComponent(botId) +
        "?_=" +
        Date.now(),
      {
        method: "GET",
        headers: { Accept: "application/json" },
        cache: "no-store",
      },
    )
      .then(function (response) {
        if (!response.ok) throw new Error("config");
        return response.json();
      })
      .then(function (data) {
        applyTheme(data && data.bot);
      })
      .catch(function () {
        console.warn("[FusionBot] Could not load the chatbot config.");
        showLogo(DEFAULT_LOGO);
      });
  }

  loadConfig();

  // Never leave the launcher hidden if the config request hangs.
  window.setTimeout(function () {
    if (!revealed) showLogo(logo.src || DEFAULT_LOGO);
  }, 2000);

  if (isOpen) {
    // Restore the previous state, but do not override a user who closed it.
    setOpen(true);
  }
})();
