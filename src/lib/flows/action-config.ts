/**
 * Settings of the action nodes: Update contact, Send email, Handoff and
 * Stripe checkout.
 */

import { z } from "zod";

const tag = z
  .string()
  .max(40)
  .refine((value) => value.trim().length > 0);

export const updateContactNodeConfigSchema = z.object({
  values: z
    .array(
      z.object({
        field: z.string().max(40).default(""),
        value: z.string().max(2_000).default(""),
      }),
    )
    .max(30)
    .default([]),
  addTags: z.array(tag).max(30).default([]),
  removeTags: z.array(tag).max(30).default([]),
});

export const sendEmailNodeConfigSchema = z.object({
  to: z.enum(["owner", "contact", "custom"]).default("owner"),
  customEmail: z.string().max(200).default(""),
  subject: z
    .string()
    .max(200, "Keep the subject under 200 characters.")
    .refine(
      (value) => value.trim().length > 0,
      "Write the email subject.",
    ),
  body: z
    .string()
    .max(20_000, "Keep the body under 20,000 characters.")
    .refine(
      (value) => value.trim().length > 0,
      "Write the email body.",
    ),
});

export const handoffNodeConfigSchema = z.object({
  message: z.string().max(2_000).default(""),
  notifyOwner: z.boolean().default(true),
});

export const stripeCheckoutNodeConfigSchema = z.object({
  priceId: z.string().max(200).default(""),
  priceLabel: z.string().max(200).default(""),
  message: z.string().max(2_000).default(""),
  buttonLabel: z.string().max(80).default("Pay now"),
  afterPaymentFlowId: z.string().max(64).default(""),
  cancelledFlowId: z.string().max(64).default(""),
});

/** Flow variables supplied to the "After payment" and "If cancelled" runs. */
export const STRIPE_PAYMENT_VARIABLES = [
  {
    key: "payment_status",
    label: "Payment status",
    description: "Stripe checkout result: paid, failed or cancelled.",
  },
  {
    key: "payment_amount",
    label: "Payment amount",
    description: "Checkout total in major units, e.g. 10.00.",
  },
  {
    key: "payment_currency",
    label: "Payment currency",
    description: "Stripe currency code, e.g. EUR.",
  },
] as const;

export type UpdateContactNodeConfig = z.infer<
  typeof updateContactNodeConfigSchema
>;
export type SendEmailNodeConfig = z.infer<typeof sendEmailNodeConfigSchema>;
export type HandoffNodeConfig = z.infer<typeof handoffNodeConfigSchema>;
export type StripeCheckoutNodeConfig = z.infer<
  typeof stripeCheckoutNodeConfigSchema
>;

function asRecord(config: unknown): Record<string, unknown> {
  return config && typeof config === "object" && !Array.isArray(config)
    ? (config as Record<string, unknown>)
    : {};
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

export function readUpdateContactConfig(
  config: unknown,
): UpdateContactNodeConfig {
  const raw = asRecord(config);
  return {
    values: Array.isArray(raw.values)
      ? raw.values.map((entry) => {
          const value =
            entry && typeof entry === "object" && !Array.isArray(entry)
              ? (entry as Record<string, unknown>)
              : {};
          return {
            field: asText(value.field),
            value: asText(value.value),
          };
        })
      : [],
    addTags: asStringList(raw.addTags),
    removeTags: asStringList(raw.removeTags),
  };
}

export function readSendEmailConfig(config: unknown): SendEmailNodeConfig {
  const raw = asRecord(config);
  return {
    to:
      raw.to === "contact" || raw.to === "custom" ? raw.to : "owner",
    customEmail: asText(raw.customEmail),
    subject: asText(raw.subject),
    body: asText(raw.body),
  };
}

export function readHandoffConfig(config: unknown): HandoffNodeConfig {
  const raw = asRecord(config);
  return {
    message: asText(raw.message),
    notifyOwner:
      typeof raw.notifyOwner === "boolean" ? raw.notifyOwner : true,
  };
}

export function readStripeCheckoutConfig(
  config: unknown,
): StripeCheckoutNodeConfig {
  const raw = asRecord(config);
  return {
    priceId: asText(raw.priceId),
    priceLabel: asText(raw.priceLabel),
    message: asText(raw.message),
    buttonLabel:
      typeof raw.buttonLabel === "string" ? raw.buttonLabel : "Pay now",
    afterPaymentFlowId: asText(raw.afterPaymentFlowId),
    cancelledFlowId: asText(raw.cancelledFlowId),
  };
}

export function formatEurAmount(amount: number | null): string {
  if (amount === null || !Number.isFinite(amount)) return "—";
  return new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR",
  }).format(amount / 100);
}
