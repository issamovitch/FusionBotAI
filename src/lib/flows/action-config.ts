/**
 * Settings of the action nodes: Update contact, Send email, Handoff and
 * Stripe checkout.
 */

import { z } from "zod";

const tag = z.string().trim().min(1).max(40);

export const updateContactNodeConfigSchema = z.object({
  values: z
    .array(
      z.object({
        field: z.string().trim().max(40).default(""),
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
  customEmail: z.string().trim().max(200).default(""),
  subject: z
    .string()
    .trim()
    .min(1, "Write the email subject.")
    .max(200, "Keep the subject under 200 characters."),
  body: z
    .string()
    .trim()
    .min(1, "Write the email body.")
    .max(20_000, "Keep the body under 20,000 characters."),
});

export const handoffNodeConfigSchema = z.object({
  message: z.string().trim().max(2_000).default(""),
  notifyOwner: z.boolean().default(true),
});

export const stripeCheckoutNodeConfigSchema = z.object({
  priceId: z.string().trim().max(200).default(""),
  priceLabel: z.string().trim().max(200).default(""),
  message: z.string().trim().max(2_000).default(""),
  buttonLabel: z.string().trim().max(80).default("Pay now"),
  successUrl: z.string().trim().max(2_000).default(""),
  cancelUrl: z.string().trim().max(2_000).default(""),
});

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

export function readUpdateContactConfig(
  config: unknown,
): UpdateContactNodeConfig {
  const parsed = updateContactNodeConfigSchema.safeParse(asRecord(config));
  return parsed.success
    ? (parsed.data as UpdateContactNodeConfig)
    : { values: [], addTags: [], removeTags: [] };
}

export function readSendEmailConfig(config: unknown): SendEmailNodeConfig {
  const parsed = sendEmailNodeConfigSchema.safeParse(asRecord(config));
  return parsed.success
    ? (parsed.data as SendEmailNodeConfig)
    : { to: "owner", customEmail: "", subject: "", body: "" };
}

export function readHandoffConfig(config: unknown): HandoffNodeConfig {
  const parsed = handoffNodeConfigSchema.safeParse(asRecord(config));
  return parsed.success
    ? (parsed.data as HandoffNodeConfig)
    : { message: "", notifyOwner: true };
}

export function readStripeCheckoutConfig(
  config: unknown,
): StripeCheckoutNodeConfig {
  const parsed = stripeCheckoutNodeConfigSchema.safeParse(asRecord(config));
  return parsed.success
    ? (parsed.data as StripeCheckoutNodeConfig)
    : {
        priceId: "",
        priceLabel: "",
        message: "",
        buttonLabel: "Pay now",
        successUrl: "",
        cancelUrl: "",
      };
}

export function formatEurAmount(amount: number | null): string {
  if (amount === null || !Number.isFinite(amount)) return "—";
  return new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR",
  }).format(amount / 100);
}
