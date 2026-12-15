import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { botStripeKey, listEurPrices, StripeError } from "@/lib/stripe";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Active EUR prices of the bot's Stripe account, for the Stripe node. */
export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const key = await botStripeKey(botId);
  if (!key) {
    return jsonError("Connect Stripe in the Connections tab first.", 400);
  }

  try {
    return NextResponse.json({ prices: await listEurPrices(key) });
  } catch (error) {
    if (error instanceof StripeError) {
      return jsonError(error.message, 400);
    }
    return jsonError("Could not load Stripe prices.", 502);
  }
}
