import { z } from "zod";

import {
  instructionsTextLength,
  MAX_SYSTEM_INSTRUCTIONS_LENGTH,
} from "@/lib/instructions";

const email = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "Email is required")
  .pipe(z.email("Enter a valid email address"));

const newPassword = z
  .string()
  .min(8, "Password must be at least 8 characters")
  .max(200, "Password is too long");

export const loginSchema = z.object({
  email,
  password: z.string().min(1, "Password is required").max(200),
});

export const forgotPasswordSchema = z.object({
  email,
});

export const resetPasswordSchema = z.object({
  token: z.string().min(20, "Invalid reset link").max(200),
  password: newPassword,
});

export const registerSchema = z.object({
  email,
  password: newPassword,
});

export const changePasswordSchema = z.object({
  currentPassword: z
    .string()
    .min(1, "Enter your current password")
    .max(200, "Password is too long"),
  newPassword,
});

const userRole = z.enum(["admin", "agency"]);
const userPlan = z
  .union([z.literal(""), z.enum(["plan1", "plan2", "plan3"])])
  .optional();

/** Admin-only: create an account. */
export const createUserSchema = z.object({
  email,
  password: newPassword,
  role: userRole,
  plan: userPlan,
});

/** Admin-only: edit an account. A blank password keeps the current one. */
export const updateUserSchema = z.object({
  email,
  role: userRole,
  plan: userPlan,
  password: z
    .string()
    .max(200, "Password is too long")
    .refine(
      (value) => value === "" || value.length >= 8,
      "Password must be at least 8 characters",
    )
    .default(""),
});

export const createBotSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Bot name is required")
    .max(80, "Bot name is too long"),
  url: z
    .string()
    .trim()
    .min(1, "Website URL is required")
    .max(500, "Website URL is too long"),
});

/** Chatbot management page: manual name, owner and description. */
export const chatbotSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Chatbot name is required")
    .max(80, "Chatbot name is too long"),
  description: z
    .string()
    .trim()
    .max(2000, "Description is too long")
    .optional()
    .default(""),
  agencyId: z.string().trim().max(40, "Invalid user").optional(),
});

const dataUrl = z
  .string()
  .trim()
  .max(3_000_000, "The logo must be smaller than 2 MB")
  .refine(
    (value) => value === "" || /^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,/.test(value),
    "The logo must be a PNG, JPG, WEBP, GIF or SVG image",
  );

/** Chatbot settings tab. The API key is optional; blank keeps the saved one. */
export const chatbotConfigSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Chatbot name is required")
    .max(80, "Chatbot name is too long"),
  welcomeMessage: z
    .string()
    .trim()
    .max(500, "Welcome message is too long")
    .default(""),
  language: z.string().trim().min(1).max(10).default("en"),
  dialect: z
    .union([z.literal(""), z.string().trim().max(20)])
    .optional()
    .default(""),
  /** Access option chosen in Configurations. */
  aiAccess: z
    .union([z.literal(""), z.enum(["free", "openai", "gemini", "zai"])])
    .optional()
    .default(""),
  /** Resolved to the cheapest catalog model when missing. */
  aiProvider: z
    .union([z.literal(""), z.enum(["gemini", "openai", "zai"])])
    .optional()
    .default(""),
  model: z.string().trim().max(80).optional().default(""),
  apiKey: z.string().trim().max(300, "API key is too long").optional(),
  /** Explicitly forget the saved key (e.g. switching provider). */
  removeApiKey: z.boolean().optional().default(false),
  instructions: z
    .string()
    .refine(
      (value) =>
        instructionsTextLength(value) <= MAX_SYSTEM_INSTRUCTIONS_LENGTH,
      `System instructions are limited to ${MAX_SYSTEM_INSTRUCTIONS_LENGTH.toLocaleString(
        "en-US",
      )} characters. Long content belongs in the Knowledge Base.`,
    )
    .optional()
    .default(""),
  fallbackMessage: z
    .string()
    .trim()
    .max(1000, "Fallback message is too long")
    .optional()
    .default(""),
  temperature: z.coerce.number().min(0).max(2).default(0.4),
  maxOutputTokens: z.coerce.number().int().min(1).max(100_000).default(300),
  messageHistoryLength: z.coerce.number().int().min(0).max(100).default(20),
  active: z.boolean().optional(),
});

/** Editing a visitor contact: profile fields are editable. */
export const contactSchema = z.object({
  firstName: z
    .string()
    .trim()
    .max(80, "First name is too long")
    .optional()
    .default(""),
  lastName: z
    .string()
    .trim()
    .max(80, "Last name is too long")
    .optional()
    .default(""),
  email: z
    .union([z.literal(""), z.string().trim().email("Enter a valid email address")])
    .optional()
    .default(""),
  phone: z
    .string()
    .trim()
    .max(40, "Phone is too long")
    .optional()
    .default(""),
  gender: z
    .union([z.literal(""), z.string().trim().max(30)])
    .optional()
    .default(""),
  notes: z
    .string()
    .trim()
    .max(2000, "Notes are too long")
    .optional()
    .default(""),
  tags: z
    .array(
      z
        .string()
        .trim()
        .min(1, "Tags cannot be empty")
        .max(40, "A tag must be 40 characters or fewer"),
    )
    .max(30, "Keep up to 30 tags")
    .optional(),
  language: z
    .string()
    .trim()
    .regex(/^[a-z]{2}$/, "Invalid language")
    .optional(),
  avatarUrl: dataUrl.optional().default(""),
});

/** Admin reply from the dashboard. */
export const adminMessageSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, "Write a message first")
    .max(4000, "That message is too long (4000 characters max)"),
});

export function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Invalid request";
}
