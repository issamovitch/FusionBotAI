import * as cheerio from "cheerio";

/**
 * HTML → readable text + same-site links, without a headless browser.
 * Works for normal server-rendered sites; JavaScript-only pages come back
 * nearly empty and are rejected by the crawler with a clear error.
 */

export type ExtractedPage = {
  title: string;
  text: string;
  links: string[];
};

const SKIPPED_EXTENSIONS =
  /\.(?:pdf|zip|rar|7z|gz|tgz|tar|jpe?g|png|gif|webp|avif|svg|ico|bmp|mp4|m4v|mov|avi|wmv|flv|mp3|wav|ogg|flac|css|js|mjs|json|xml|rss|atom|woff2?|ttf|otf|eot|xlsx?|docx?|pptx?|csv|dmg|exe|pkg)$/i;

const BOILERPLATE_SELECTOR =
  "script, style, noscript, template, svg, canvas, iframe, object, embed, form, button, input, select, textarea, nav, footer, aside";

const CONTENT_BLOCK_SELECTOR =
  "h1, h2, h3, h4, h5, h6, p, li, blockquote, pre, td, th, dd, dt, figcaption";

export function canonicalHost(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
}

function resolveLink(base: URL, href: string): URL | null {
  try {
    const url = new URL(href, base);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    url.hash = "";
    return url;
  } catch {
    return null;
  }
}

function cleanInline(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function extractPage(
  html: string,
  pageUrl: string,
  siteHost: string,
): ExtractedPage {
  const $ = cheerio.load(html);
  const base = new URL(pageUrl);

  const title = cleanInline($("title").first().text());
  const description = cleanInline(
    $('meta[name="description"]').attr("content") ??
      $('meta[property="og:description"]').attr("content") ??
      "",
  );

  const links = new Set<string>();
  $("a[href]").each((_, element) => {
    const href = $(element).attr("href");
    if (!href) return;
    const url = resolveLink(base, href);
    if (!url) return;
    if (canonicalHost(url.hostname) !== siteHost) return;
    if (SKIPPED_EXTENSIONS.test(url.pathname)) return;
    links.add(url.toString());
  });

  $(BOILERPLATE_SELECTOR).remove();

  const main = $("main, article, [role='main']").first();
  const root =
    main.length > 0 && cleanInline(main.text()).length > 200 ? main : $("body");

  const blocks: string[] = [];
  const seen = new Set<string>();
  root.find(CONTENT_BLOCK_SELECTOR).each((_, element) => {
    const block = cleanInline($(element).text());
    if (block.length < 2) return;
    if (seen.has(block)) return;
    seen.add(block);
    blocks.push(block);
  });

  let bodyText = blocks.join("\n\n");
  if (bodyText.length < 200) bodyText = cleanInline(root.text());

  const text = [description, bodyText]
    .filter((part) => part.length > 0)
    .join("\n\n")
    .slice(0, 250_000)
    .trim();

  return { title, text, links: [...links] };
}
