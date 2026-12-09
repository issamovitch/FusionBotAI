import { NextResponse } from "next/server";
import { z } from "zod";

import { POST as jvzooIpn } from "@/app/api/jvzoo/ipn/route";
import {
  jvzooProductConfig,
  jvzooSignature,
  verifyJvzooSignature,
  type JvzooPayload,
} from "@/lib/jvzoo";
import { firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

const schema = z.object({
  action: z.enum([
    "SALE",
    "BILL",
    "RFND",
    "CGBK",
    "CANCEL-REBILL",
    "UNCANCEL-REBILL",
  ]),
  plan: z.enum(["plan1", "plan2", "plan3"]),
  email: z.email("Enter a valid email"),
  name: z.string().trim().max(120).default("Test Buyer"),
  amount: z.string().trim().max(20).default("27.00"),
  sendTwice: z.boolean().default(false),
});

/** Only available while developing: never ship a signing oracle. */
function notInProduction() {
  return process.env.NODE_ENV === "production";
}

function buildPayload(
  action: string,
  productId: string,
  email: string,
  name: string,
  amount: string,
  secret: string,
): JvzooPayload {
  const payload: JvzooPayload = {
    caffitid: "devtest",
    ccustcc: "US",
    ccustemail: email,
    ccustname: name,
    ccuststate: "",
    cproditem: productId,
    cprodtitle: "FusionBot AI (dev simulator)",
    cprodtype: action === "BILL" ? "RECURRING" : "STANDARD",
    ctransaction: action,
    ctransaffiliate: "",
    ctransamount: amount,
    ctranspaymentmethod: "PYPL",
    ctransreceipt: `DEV${Date.now().toString(36).toUpperCase()}`,
    ctranstime: String(Math.floor(Date.now() / 1000)),
    ctransvendor: "",
    cupsellreceipt: "",
    cvendthru: "",
  };

  payload.cverify = jvzooSignature(payload, secret);
  return payload;
}

async function deliver(payload: JvzooPayload) {
  const body = new URLSearchParams(payload).toString();
  const request = new Request("http://dev.local/api/jvzoo/ipn", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body,
  });

  const response = await jvzooIpn(request);
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    json = null;
  }

  return { httpStatus: response.status, body: json };
}

export async function POST(request: Request) {
  if (notInProduction()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const secret = process.env.JVZ_SECRET?.trim() || "";
  if (!secret) {
    return NextResponse.json(
      { error: "JVZ_SECRET is not set in .env" },
      { status: 500 },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: firstIssue(parsed.error) },
      { status: 400 },
    );
  }

  const { action, plan, email, name, amount, sendTwice } = parsed.data;
  const productId = jvzooProductConfig()[plan];

  if (!productId) {
    return NextResponse.json(
      { error: `JVZ_${plan.toUpperCase()}_ID is not set in .env` },
      { status: 400 },
    );
  }

  const payload = buildPayload(action, productId, email, name, amount, secret);

  // Guard against a broken signature helper turning the simulator into a
  // misleading "everything works" button.
  if (!verifyJvzooSignature(payload, secret)) {
    return NextResponse.json(
      { error: "Signature self-check failed" },
      { status: 500 },
    );
  }

  const first = await deliver(payload);
  const second = sendTwice ? await deliver(payload) : null;

  return NextResponse.json({
    payload,
    first,
    second,
  });
}
