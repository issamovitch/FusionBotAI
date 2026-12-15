import "server-only";

import { db } from "@/lib/db";
import type { SessionRole } from "@/lib/session-token";

/**
 * Number of real contacts (never dashboard test contacts) currently in
 * handoff mode. Admins see every chatbot; agencies only their own bots.
 */
export async function countHandoffContacts(user: {
  id: string;
  role: SessionRole;
}): Promise<number> {
  return db.contact.count({
    where: {
      channel: { not: "test" },
      handoffAt: { not: null },
      ...(user.role === "agency"
        ? { bot: { is: { agencyId: user.id } } }
        : {}),
    },
  });
}
