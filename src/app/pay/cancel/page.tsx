import type { Metadata } from "next";

import { PayResult } from "@/components/pay-result";
import { handleCheckoutCancelled } from "@/lib/flows/checkout-confirmation";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Payment cancelled" };

export default async function PayCancelPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const raw = params.session_id;
  const sessionId =
    typeof raw === "string" ? raw : Array.isArray(raw) ? (raw[0] ?? "") : "";

  if (sessionId) {
    try {
      await handleCheckoutCancelled(sessionId);
    } catch (error) {
      console.error(
        "[pay/cancel] Could not handle cancellation:",
        error instanceof Error ? error.message : "unknown error",
      );
    }
  }

  return <PayResult kind="cancel" />;
}
