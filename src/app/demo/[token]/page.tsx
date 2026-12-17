import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";

import { DemoPreviewBanner } from "@/components/widget/demo-preview-banner";
import { InjectWidget } from "@/components/widget/inject-widget";
import { appBaseUrl } from "@/lib/app-url";
import { checkEmbeddable } from "@/lib/embed-check";
import { resolveMagicLink } from "@/lib/magic-links";
import { fetchProxiedPreview } from "@/lib/magic-preview";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Chatbot preview",
  robots: { index: false, follow: false },
};

function siteLabel(targetUrl: string): string {
  try {
    const url = new URL(targetUrl);
    return url.hostname.replace(/^www\./i, "") || targetUrl;
  } catch {
    return targetUrl;
  }
}

async function requestOrigin(): Promise<string> {
  try {
    const store = await headers();
    const host = store.get("x-forwarded-host") ?? store.get("host");
    if (host) {
      const proto =
        store.get("x-forwarded-proto") ??
        (host.includes("localhost") ? "http" : "https");
      return `${proto}://${host}`;
    }
  } catch {
    /* fall back to APP_URL */
  }
  try {
    return new URL(appBaseUrl()).origin;
  } catch {
    return "http://localhost:3000";
  }
}

/**
 * Magic Link page: shows the target website full-screen and overlays this
 * chatbot's widget. When the target blocks iframes, a safely proxied HTML copy
 * is rendered in a sandboxed srcdoc iframe; the placeholder only appears when
 * fetching that page fails.
 */
export default async function MagicLinkPage(props: PageProps<"/demo/[token]">) {
  const { token } = await props.params;
  const link = await resolveMagicLink(token);
  if (!link) notFound();

  const appOrigin = await requestOrigin();
  const embed = await checkEmbeddable(link.targetUrl, appOrigin);
  const site = siteLabel(link.targetUrl);

  let proxiedHtml: string | null = null;
  let proxyFailure: string | null = null;
  if (!embed.embeddable) {
    const proxied = await fetchProxiedPreview(link.targetUrl);
    if (proxied.ok) {
      proxiedHtml = proxied.html;
    } else {
      proxyFailure = proxied.reason;
    }
  }

  return (
    <>
      {embed.embeddable ? (
        <main className="h-dvh w-full overflow-hidden bg-white">
          <iframe
            src={link.targetUrl}
            title={`${site} with ${link.bot.name} chat widget`}
            className="h-full w-full border-0"
            allow="clipboard-write; camera; microphone"
            referrerPolicy="no-referrer-when-downgrade"
          />
        </main>
      ) : proxiedHtml ? (
        <main className="h-dvh w-full overflow-hidden bg-white">
          <DemoPreviewBanner site={site} botName={link.bot.name} />
          <iframe
            srcDoc={proxiedHtml}
            title={`Preview of ${site} with ${link.bot.name} chat widget`}
            className="h-full w-full border-0"
            sandbox="allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox"
            referrerPolicy="no-referrer"
          />
        </main>
      ) : (
        <main className="flex min-h-dvh items-center justify-center bg-zinc-50 px-6 py-16">
          <div className="w-full max-w-md rounded-2xl border border-zinc-200 bg-white p-8 text-center shadow-sm">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/fusionbot-logo.svg"
              alt=""
              className="mx-auto h-12 w-12 rounded-full ring-1 ring-zinc-200"
            />
            <p className="mt-5 text-[11px] font-semibold uppercase tracking-[0.18em] text-zinc-400">
              Live preview
            </p>
            <h1 className="mt-1.5 text-xl font-semibold tracking-tight text-zinc-900">
              {site}
            </h1>
            <p className="mt-4 text-sm font-semibold text-zinc-800">
              This site can&apos;t be previewed live
            </p>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-500">
              {proxyFailure ||
                embed.reason ||
                "The website blocks being embedded inside another page."}
            </p>
            <p className="mt-4 text-sm leading-relaxed text-zinc-600">
              The <span className="font-semibold">{link.bot.name}</span> chat
              widget is still available in the corner — try it now.
            </p>
            <a
              href={link.targetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-6 inline-flex items-center justify-center rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white no-underline shadow-sm transition hover:bg-brand-700"
            >
              Open {site} in a new tab
            </a>
          </div>
        </main>
      )}
      <InjectWidget botId={link.bot.publicId} />
    </>
  );
}
