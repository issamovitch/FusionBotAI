/**
 * Server-rendered HTML for Magic Link demo pages.
 *
 * The demo page is served as a plain HTML response so a proxied site's own
 * scripts execute normally on the separate DEMO_URL origin. The chatbot widget
 * is always injected by the outer demo page, never inside the proxied site.
 */

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function widgetScriptTag(origin: string, botPublicId: string): string {
  const base = origin.replace(/\/+$/, "");
  return `<script src="${escapeHtml(base)}/widget.js" data-bot="${escapeHtml(botPublicId)}" async></script>`;
}

const BANNER_STYLE = `<style id="fb-demo-banner-style">
#fb-demo-banner{position:fixed!important;top:0!important;left:0!important;right:0!important;z-index:2147482000!important;display:flex!important;align-items:flex-start!important;justify-content:space-between!important;gap:12px!important;margin:0!important;padding:8px 16px!important;width:auto!important;height:auto!important;max-width:none!important;box-sizing:border-box!important;background:rgba(255,255,255,.96)!important;color:#3f3f46!important;border:0!important;border-bottom:1px solid #e4e4e7!important;box-shadow:0 1px 4px rgba(15,23,42,.08)!important;font:12px/1.4 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif!important;text-align:left!important;text-transform:none!important;letter-spacing:normal!important;transform:none!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important}
#fb-demo-banner *{box-sizing:border-box!important}
#fb-demo-banner p{margin:0!important;padding:0!important;color:#3f3f46!important;font:inherit!important;background:none!important;border:0!important;min-width:0!important}
#fb-demo-banner strong{color:#18181b!important;font-weight:600!important}
#fb-demo-banner-close{flex:0 0 auto!important;display:flex!important;align-items:center!important;justify-content:center!important;width:20px!important;height:20px!important;margin:0!important;padding:0!important;border:0!important;border-radius:999px!important;background:transparent!important;color:#71717a!important;font:16px/1 system-ui,sans-serif!important;cursor:pointer!important;box-shadow:none!important}
#fb-demo-banner-close:hover{background:#e4e4e7!important;color:#18181b!important}
</style>`;

function bannerMarkup(site: string, botName: string): string {
  return `<div id="fb-demo-banner" role="status"><p>Demo preview of <strong>${escapeHtml(site)}</strong> with <strong>${escapeHtml(botName)}</strong>. Some parts of the site may not work in preview.</p><button id="fb-demo-banner-close" type="button" aria-label="Dismiss preview notice">&times;</button></div>`;
}

const BANNER_SCRIPT = `<script>
(function(){
  var banner = document.getElementById("fb-demo-banner");
  var closeButton = document.getElementById("fb-demo-banner-close");
  if (!banner || !closeButton) return;
  closeButton.addEventListener("click", function () {
    if (banner.parentNode) banner.parentNode.removeChild(banner);
  });
})();
</script>`;

function lastClosingTag(html: string, tag: string): { index: number } | null {
  const pattern = new RegExp(`</${tag}\\s*>`, "gi");
  let last: { index: number } | null = null;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html))) {
    last = { index: match.index };
  }
  return last;
}

function injectIntoHead(html: string, content: string): string {
  const close = lastClosingTag(html, "head");
  if (close) {
    return `${html.slice(0, close.index)}${content}${html.slice(close.index)}`;
  }
  const open = /<head\b[^>]*>/i.exec(html);
  if (open && open.index !== undefined) {
    const insertAt = open.index + open[0].length;
    return `${html.slice(0, insertAt)}${content}${html.slice(insertAt)}`;
  }
  return `${content}${html}`;
}

function appendToDocument(html: string, content: string): string {
  const bodyClose = lastClosingTag(html, "body");
  if (bodyClose) {
    return `${html.slice(0, bodyClose.index)}${content}${html.slice(bodyClose.index)}`;
  }
  const htmlClose = lastClosingTag(html, "html");
  if (htmlClose) {
    return `${html.slice(0, htmlClose.index)}${content}${html.slice(htmlClose.index)}`;
  }
  return `${html}${content}`;
}

/** Injects the dismissible banner and outer widget into proxied site HTML. */
export function buildProxiedDemoHtml({
  html,
  origin,
  site,
  botName,
  botPublicId,
}: {
  html: string;
  origin: string;
  site: string;
  botName: string;
  botPublicId: string;
}): string {
  const withStyle = injectIntoHead(html, BANNER_STYLE);
  const overlay =
    bannerMarkup(site, botName) +
    BANNER_SCRIPT +
    widgetScriptTag(origin, botPublicId);
  return appendToDocument(withStyle, overlay);
}

/** Full demo page when the target allows being shown in an iframe. */
export function buildIframeDemoHtml({
  targetUrl,
  origin,
  site,
  botName,
  botPublicId,
}: {
  targetUrl: string;
  origin: string;
  site: string;
  botName: string;
  botPublicId: string;
}): string {
  const title = escapeHtml(`${site} with ${botName}`);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${title}</title>
<style>html,body{margin:0;padding:0;width:100%;height:100%;overflow:hidden;background:#fff}#fb-demo-frame{display:block;width:100%;height:100%;border:0}</style>
</head>
<body>
<iframe id="fb-demo-frame" src="${escapeHtml(targetUrl)}" title="${title}" allow="clipboard-write; camera; microphone" referrerpolicy="no-referrer-when-downgrade"></iframe>
${widgetScriptTag(origin, botPublicId)}
</body>
</html>`;
}

/** Fallback card shown only when proxied fetching fails. */
export function buildFallbackDemoHtml({
  targetUrl,
  origin,
  site,
  botName,
  botPublicId,
  reason,
}: {
  targetUrl: string;
  origin: string;
  site: string;
  botName: string;
  botPublicId: string;
  reason: string;
}): string {
  const safeSite = escapeHtml(site);
  const safeBot = escapeHtml(botName);
  const safeReason = escapeHtml(reason);
  const logoSrc = `${escapeHtml(origin.replace(/\/+$/, ""))}/fusionbot-logo.svg`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>${escapeHtml(`${site} preview`)}</title>
<style>
html,body{margin:0;padding:0;min-height:100%;background:#fafafa;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#18181b}
.fb-fallback{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:64px 24px;box-sizing:border-box}
.fb-fallback-card{width:100%;max-width:448px;border:1px solid #e4e4e7;border-radius:16px;background:#fff;padding:32px;text-align:center;box-shadow:0 12px 30px -18px rgba(15,23,42,.25);box-sizing:border-box}
.fb-fallback-card img{width:48px;height:48px;border-radius:999px;box-shadow:0 0 0 1px #e4e4e7;display:inline-block}
.fb-eyebrow{margin:20px 0 0;font-size:11px;font-weight:600;letter-spacing:.18em;text-transform:uppercase;color:#a1a1aa}
.fb-fallback-card h1{margin:6px 0 0;font-size:20px;font-weight:600;letter-spacing:-.01em;color:#18181b}
.fb-headline{margin:16px 0 0;font-size:14px;font-weight:600;color:#27272a}
.fb-reason{margin:6px 0 0;font-size:14px;line-height:1.55;color:#71717a}
.fb-note{margin:16px 0 0;font-size:14px;line-height:1.55;color:#52525b}
.fb-note strong{font-weight:600}
.fb-open{display:inline-flex;align-items:center;justify-content:center;margin-top:24px;padding:10px 16px;border-radius:8px;background:#4f46e5;color:#fff;font-size:14px;font-weight:600;text-decoration:none;box-shadow:0 1px 2px rgba(15,23,42,.08)}
.fb-open:hover{background:#4338ca}
</style>
</head>
<body>
<main class="fb-fallback">
  <div class="fb-fallback-card">
    <img src="${logoSrc}" alt="">
    <p class="fb-eyebrow">Live preview</p>
    <h1>${safeSite}</h1>
    <p class="fb-headline">This site can&#39;t be previewed live</p>
    <p class="fb-reason">${safeReason}</p>
    <p class="fb-note">The <strong>${safeBot}</strong> chat widget is still available in the corner — try it now.</p>
    <a class="fb-open" href="${escapeHtml(targetUrl)}" target="_blank" rel="noopener noreferrer">Open ${safeSite} in a new tab</a>
  </div>
</main>
${widgetScriptTag(origin, botPublicId)}
</body>
</html>`;
}

export function buildDemoNotFoundHtml(): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>Preview not found</title>
<style>html,body{margin:0;min-height:100%;background:#fafafa;font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#3f3f46}.wrap{min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;text-align:center}.card{max-width:420px;background:#fff;border:1px solid #e4e4e7;border-radius:16px;padding:32px}.card h1{margin:0;font-size:20px;color:#18181b}.card p{margin:10px 0 0;font-size:14px;line-height:1.55}</style>
</head>
<body><div class="wrap"><div class="card"><h1>Preview not found</h1><p>This magic link is invalid, expired, inactive or has been deleted.</p></div></div></body>
</html>`;
}
