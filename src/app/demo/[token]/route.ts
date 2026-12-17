import { checkEmbeddable } from "@/lib/embed-check";
import {
  buildDemoNotFoundHtml,
  buildFallbackDemoHtml,
  buildIframeDemoHtml,
  buildProxiedDemoHtml,
} from "@/lib/magic-demo-html";
import { resolveMagicLink } from "@/lib/magic-links";
import { fetchProxiedPreview } from "@/lib/magic-preview";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

type Params = { params: Promise<{ token: string }> };

function siteLabel(targetUrl: string): string {
  try {
    const url = new URL(targetUrl);
    return url.hostname.replace(/^www\./i, "") || targetUrl;
  } catch {
    return targetUrl;
  }
}

function requestOrigin(request: Request): string {
  const headers = request.headers;
  const host = (headers.get("x-forwarded-host") ?? headers.get("host") ?? "")
    .split(",")[0]
    ?.trim();
  if (host) {
    const protoHeader = headers.get("x-forwarded-proto");
    const proto = protoHeader
      ? protoHeader.split(",")[0]?.trim() ?? "https"
      : host.includes("localhost") || host.startsWith("127.")
        ? "http"
        : "https";
    try {
      return new URL(`${proto}://${host}`).origin;
    } catch {
      /* fall back to request.url */
    }
  }
  try {
    return new URL(request.url).origin;
  } catch {
    return "http://127.0.0.1:3000";
  }
}

function htmlResponse(html: string, status = 200): Response {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex, nofollow",
      "Referrer-Policy": "no-referrer",
    },
  });
}

/**
 * Magic Link demo page on the separate DEMO_URL origin.
 * - Allows framing: target site in a normal full-page iframe.
 * - Blocks framing: server-fetched HTML served directly so its scripts work,
 *   with our banner and the chatbot widget injected on top.
 * - Fetch failure: friendly fallback card.
 */
export async function GET(request: Request, { params }: Params) {
  const { token } = await params;
  const link = await resolveMagicLink(token);
  if (!link) return htmlResponse(buildDemoNotFoundHtml(), 404);

  const appOrigin = requestOrigin(request);
  const embed = await checkEmbeddable(link.targetUrl, appOrigin);
  const site = siteLabel(link.targetUrl);
  const shared = {
    origin: appOrigin,
    site,
    botName: link.bot.name,
    botPublicId: link.bot.publicId,
  };

  if (embed.embeddable) {
    return htmlResponse(
      buildIframeDemoHtml({
        targetUrl: link.targetUrl,
        ...shared,
      }),
    );
  }

  const proxied = await fetchProxiedPreview(link.targetUrl);
  if (proxied.ok) {
    return htmlResponse(
      buildProxiedDemoHtml({
        html: proxied.html,
        ...shared,
      }),
    );
  }

  return htmlResponse(
    buildFallbackDemoHtml({
      targetUrl: link.targetUrl,
      reason:
        proxied.reason ||
        embed.reason ||
        "The website blocks being embedded inside another page.",
      ...shared,
    }),
  );
}
