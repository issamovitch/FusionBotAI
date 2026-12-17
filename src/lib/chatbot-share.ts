export type ChatbotShareLink = {
  label: string;
  value: string;
  openHref: string;
};

/** Same Share links on every chatbot and contact page. */
export function chatbotShareLinks(
  origin: string,
  publicId: string,
): ChatbotShareLink[] {
  const encoded = encodeURIComponent(publicId);
  return [
    {
      label: "Widget page",
      value: `${origin}/widget/${encoded}`,
      openHref: `/widget/${encoded}`,
    },
    {
      label: "Full-screen chatbot",
      value: `${origin}/chatbot/${encoded}`,
      openHref: `/chatbot/${encoded}`,
    },
  ];
}

/** Same embed snippet in every Code dialog. */
export function chatbotEmbedSnippet(origin: string, publicId: string): string {
  return `<script src="${origin}/widget.js" data-bot="${publicId}" async></script>`;
}
