import type { Prisma } from "@prisma/client";

/** Fields needed by the chatbot Contacts tab. */
export const CONTACT_SELECT = {
  id: true,
  botId: true,
  avatarUrl: true,
  channel: true,
  visitorId: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  language: true,
  gender: true,
  notes: true,
  country: true,
  ip: true,
  userAgent: true,
  browser: true,
  browserVersion: true,
  platform: true,
  platformVersion: true,
  device: true,
  isMobile: true,
  isTablet: true,
  isDesktop: true,
  customFields: true,
  firstSeen: true,
  lastSeen: true,
  _count: { select: { messages: true } },
} as const;

type ContactRecord = Prisma.ContactGetPayload<{ select: typeof CONTACT_SELECT }>;

/** A per-bot extra contact field defined by the agency. */
export type ContactAttributeRow = {
  id: string;
  name: string;
  key: string;
  type: string;
};

function stringRecord(value: Prisma.JsonValue): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const output: Record<string, string> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === "string") output[key] = entry;
  }
  return output;
}

export type ContactRow = {
  id: string;
  botId: string;
  avatarUrl: string | null;
  channel: string;
  visitorId: string;
  displayName: string;
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  language: string;
  gender: string | null;
  notes: string | null;
  country: string | null;
  ip: string | null;
  userAgent: string | null;
  browser: string | null;
  browserVersion: string | null;
  platform: string | null;
  platformVersion: string | null;
  device: string | null;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
  customFields: Record<string, string>;
  messages: number;
  firstSeen: string;
  lastSeen: string;
};

export const LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  ar: "Arabic",
  fr: "French",
  es: "Spanish",
  de: "German",
  it: "Italian",
  pt: "Portuguese",
  tr: "Turkish",
  nl: "Dutch",
  ru: "Russian",
  zh: "Chinese",
  ja: "Japanese",
  hi: "Hindi",
};

export function languageName(code: string): string {
  return LANGUAGE_NAMES[code] ?? code.toUpperCase();
}

export function contactDisplayName(contact: {
  firstName: string | null;
  lastName: string | null;
  visitorId: string;
}): string {
  const full = [contact.firstName, contact.lastName]
    .filter((part) => part && part.trim())
    .join(" ")
    .trim();
  if (full) return full;

  const suffix = contact.visitorId.replace(/[^A-Za-z0-9]/g, "").slice(-4);
  return `Guest ${suffix.toUpperCase() || "0000"}`;
}

export function toContactRow(contact: ContactRecord): ContactRow {
  return {
    id: contact.id,
    botId: contact.botId,
    avatarUrl: contact.avatarUrl
      ? `/api/chatbots/${contact.botId}/contacts/${contact.id}/avatar`
      : null,
    channel: contact.channel,
    visitorId: contact.visitorId,
    displayName: contactDisplayName(contact),
    firstName: contact.firstName,
    lastName: contact.lastName,
    email: contact.email,
    phone: contact.phone,
    language: contact.language,
    gender: contact.gender,
    notes: contact.notes,
    country: contact.country,
    ip: contact.ip,
    userAgent: contact.userAgent,
    browser: contact.browser,
    browserVersion: contact.browserVersion,
    platform: contact.platform,
    platformVersion: contact.platformVersion,
    device: contact.device,
    isMobile: contact.isMobile,
    isTablet: contact.isTablet,
    isDesktop: contact.isDesktop,
    customFields: stringRecord(contact.customFields),
    messages: contact._count.messages,
    firstSeen: contact.firstSeen.toISOString(),
    lastSeen: contact.lastSeen.toISOString(),
  };
}
