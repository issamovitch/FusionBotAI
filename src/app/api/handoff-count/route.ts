import { NextResponse } from "next/server";

import { apiUser } from "@/lib/auth-guard";
import { countHandoffContacts } from "@/lib/handoff";

export const dynamic = "force-dynamic";

/** GET /api/handoff-count — handoff-mode contacts visible to the signed-in user. */
export async function GET() {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const count = await countHandoffContacts(auth.user);
  return NextResponse.json({ count });
}
