import type { SessionRole } from "@/lib/session-token";

export const ROLE_LABELS: Record<SessionRole, string> = {
  admin: "Admin",
  agency: "Agency",
};

export const ROLE_BADGES: Record<SessionRole, string> = {
  admin: "bg-violet-100 text-violet-700 ring-violet-200",
  agency: "bg-brand-100 text-brand-700 ring-brand-200",
};
