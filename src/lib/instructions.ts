/** System instructions limit and plain-text counter shared by form + server. */

export const MAX_SYSTEM_INSTRUCTIONS_LENGTH = 10_000;

/** Visible character count for the rich-text/system instructions HTML. */
export function instructionsTextLength(html: string): number {
  return html
    .replace(/<[^>]*>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .length;
}
