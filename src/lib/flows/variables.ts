/**
 * Flow variables.
 *
 * One placeholder syntax everywhere: `{variable_name}`.
 *
 * Groups:
 * - contact fields (first/last name, full name, email, phone, avatar);
 * - custom attributes defined per bot;
 * - bot variables (same value for every visitor);
 * - flow variables (kept in memory for one run);
 * - system variables (computed, never stored).
 *
 * Variable names are unique per bot across all groups (enforced when a
 * variable is created or renamed), so resolving them never has to pick a
 * winner between two definitions.
 */

import { STRIPE_PAYMENT_VARIABLES } from "@/lib/flows/action-config";

export const VARIABLE_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const VARIABLE_TOKEN = /\{([A-Za-z_][A-Za-z0-9_]*)\}/g;

export const CONTACT_FIELDS = [
  {
    key: "first_name",
    label: "First name",
    description: "The contact's first name.",
  },
  {
    key: "last_name",
    label: "Last name",
    description: "The contact's last name.",
  },
  {
    key: "name",
    label: "Full name",
    description:
      "First and last name joined. Writing it splits on the first space.",
  },
  {
    key: "email",
    label: "Email",
    description: "The contact's email address.",
  },
  {
    key: "phone",
    label: "Phone",
    description: "The contact's phone number.",
  },
  {
    key: "avatar",
    label: "Avatar",
    description: "The contact's avatar URL.",
  },
] as const;

export type ContactFieldKey = (typeof CONTACT_FIELDS)[number]["key"];

export const SYSTEM_VARIABLES = [
  {
    key: "bot_name",
    label: "Bot name",
    description: "The chatbot's name.",
  },
  {
    key: "today",
    label: "Today",
    description: "Today's date (YYYY-MM-DD).",
  },
  {
    key: "visitor_country",
    label: "Visitor country",
    description: "Country detected from the visitor's request, when known.",
  },
  {
    key: "is_open",
    label: "Is open",
    description:
      "yes while the chatbot is inside its business hours, otherwise no.",
  },
] as const;

export type SystemVariableKey = (typeof SYSTEM_VARIABLES)[number]["key"];

/** Keys that always exist and can never be created as attributes/variables. */
export const RESERVED_VARIABLE_KEYS: readonly string[] = [
  ...CONTACT_FIELDS.map((field) => field.key),
  ...SYSTEM_VARIABLES.map((variable) => variable.key),
  ...STRIPE_PAYMENT_VARIABLES.map((variable) => variable.key),
];

export function isReservedVariableKey(key: string): boolean {
  return RESERVED_VARIABLE_KEYS.includes(key);
}

export type VariableDefinition = {
  key: string;
  name: string;
  kind: string;
};

/** Contact fields and system variables as uniqueness definitions. */
export function reservedVariableDefinitions(): VariableDefinition[] {
  return [
    ...CONTACT_FIELDS.map((field) => ({
      key: field.key,
      name: field.label,
      kind: "contact field",
    })),
    ...SYSTEM_VARIABLES.map((variable) => ({
      key: variable.key,
      name: variable.label,
      kind: "system variable",
    })),
    ...STRIPE_PAYMENT_VARIABLES.map((variable) => ({
      key: variable.key,
      name: variable.label,
      kind: "Stripe checkout variable",
    })),
  ];
}

/** Case/whitespace-insensitive form used for duplicate display names. */
export function normalizeVariableName(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}

/**
 * Builds the `{key}` placeholder from a display name. The key is generated
 * once when the variable is created and never changes afterwards.
 */
export function variableKeyFromName(name: string): string {
  const slug = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);

  if (!slug) return "variable";
  return /^[0-9]/.test(slug) ? `v_${slug}` : slug;
}

/** Human label of a contact/system key, used in error messages. */
export function reservedVariableLabel(key: string): {
  label: string;
  kind: string;
} | null {
  const contact = CONTACT_FIELDS.find((field) => field.key === key);
  if (contact) return { label: contact.label, kind: "contact field" };

  const system = SYSTEM_VARIABLES.find((variable) => variable.key === key);
  if (system) return { label: system.label, kind: "system variable" };

  const stripe = STRIPE_PAYMENT_VARIABLES.find(
    (variable) => variable.key === key,
  );
  if (stripe) {
    return { label: stripe.label, kind: "Stripe checkout variable" };
  }

  return null;
}

export type VariableGroup =
  | "contact_field"
  | "custom_attribute"
  | "bot_variable"
  | "flow_variable"
  | "system";

export const VARIABLE_GROUP_LABELS: Record<VariableGroup, string> = {
  contact_field: "Contact fields",
  custom_attribute: "Custom attributes",
  bot_variable: "Bot variables",
  flow_variable: "Flow variables",
  system: "System variables",
};

export type VariableOption = {
  key: string;
  label: string;
  group: VariableGroup;
  description?: string;
  readOnly?: boolean;
};

export type VariableCatalogInput = {
  attributes?: ReadonlyArray<{ key: string; name: string; type: string }>;
  botVariables?: ReadonlyArray<{ key: string; name: string }>;
  flowVariables?: ReadonlyArray<{ key: string; label?: string }>;
};

/**
 * Every variable the picker can offer, grouped by kind. Contact and system
 * variables are always present; attributes/bot/flow variables are supplied by
 * the caller (the bot and the current flow).
 */
export function buildVariableCatalog({
  attributes = [],
  botVariables = [],
  flowVariables = [],
}: VariableCatalogInput = {}): VariableOption[] {
  const seen = new Set<string>();
  const options: VariableOption[] = [
    ...CONTACT_FIELDS.map((field) => ({
      key: field.key,
      label: field.label,
      group: "contact_field" as const,
      description: field.description,
    })),
    ...attributes.map((attribute) => ({
      key: attribute.key,
      label: attribute.name,
      group: "custom_attribute" as const,
      description: `Custom ${attribute.type} attribute.`,
    })),
    ...botVariables.map((variable) => ({
      key: variable.key,
      label: variable.name,
      group: "bot_variable" as const,
      description: "Same value for every visitor.",
    })),
    ...flowVariables.map((variable) => ({
      key: variable.key,
      label: variable.label ?? variable.key,
      group: "flow_variable" as const,
      description: "Available during this flow run only.",
    })),
    ...SYSTEM_VARIABLES.map((variable) => ({
      key: variable.key,
      label: variable.label,
      group: "system" as const,
      description: variable.description,
      readOnly: true,
    })),
  ];

  // Names are unique per bot; keep the first definition if stale data repeats.
  return options.filter((option) => {
    const normalized = option.key.toLowerCase();
    if (seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

export type VariableContact = {
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  avatarUrl: string | null;
  country: string | null;
};

export type VariableContext = {
  botName: string;
  contact: VariableContact;
  attributes?: ReadonlyArray<{ key: string; value: string }>;
  botVariables?: ReadonlyArray<{ key: string; value: string }>;
  /** In-memory values collected during this flow run. */
  flowVariables?: Record<string, unknown>;
  /** Business-hours status for `{is_open}` (yes/no). Defaults to open. */
  isOpen?: boolean;
  now?: Date;
};

function asText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "";
}

function todayIso(now: Date): string {
  return now.toISOString().slice(0, 10);
}

/** First + last name, collapsing repeated whitespace. */
export function joinContactName(
  firstName: string | null | undefined,
  lastName: string | null | undefined,
): string {
  return [firstName, lastName]
    .map((part) => (part ?? "").trim())
    .filter(Boolean)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Writing `{name}`: the first word becomes the first name, everything after
 * the first whitespace run becomes the last name.
 */
export function splitContactName(value: string): {
  firstName: string | null;
  lastName: string | null;
} {
  const clean = value.trim().replace(/\s+/g, " ");
  if (!clean) return { firstName: null, lastName: null };

  const match = clean.match(/^(\S+)(?:\s+(.*))?$/);
  if (!match) return { firstName: clean, lastName: null };

  const firstName = match[1] || null;
  const lastName = (match[2] ?? "").trim() || null;
  return { firstName, lastName };
}

/**
 * Every variable value for interpolation, already stringified. Unknown keys
 * simply do not appear in the map.
 */
export function resolveVariables(context: VariableContext): Record<string, string> {
  const values: Record<string, string> = {
    bot_name: context.botName,
    today: todayIso(context.now ?? new Date()),
    visitor_country: context.contact.country ?? "",
    is_open: context.isOpen === false ? "no" : "yes",
    first_name: context.contact.firstName ?? "",
    last_name: context.contact.lastName ?? "",
    name: joinContactName(context.contact.firstName, context.contact.lastName),
    email: context.contact.email ?? "",
    phone: context.contact.phone ?? "",
    avatar: context.contact.avatarUrl ?? "",
  };

  for (const attribute of context.attributes ?? []) {
    values[attribute.key] = asText(attribute.value);
  }

  for (const variable of context.botVariables ?? []) {
    values[variable.key] = asText(variable.value);
  }

  for (const [key, value] of Object.entries(context.flowVariables ?? {})) {
    values[key] = asText(value);
  }

  return values;
}

/**
 * Replaces `{key}` with its resolved value. Unknown placeholders stay visible
 * instead of silently disappearing, so a typo is easy to spot in the builder.
 */
export function interpolateVariables(
  template: string,
  values: Record<string, string>,
): string {
  return template.replace(VARIABLE_TOKEN, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(values, key)
      ? (values[key] ?? "")
      : match,
  );
}

export type ContactFieldPatch = {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
  phone?: string | null;
  avatarUrl?: string | null;
};

/**
 * Maps a contact field placeholder to the columns it writes. `{name}` splits
 * into first/last; email is normalised to lower case like the contact API.
 */
export function contactFieldPatch(
  field: string,
  raw: string,
): ContactFieldPatch {
  const value = raw.trim();

  switch (field) {
    case "first_name":
      return { firstName: value || null };
    case "last_name":
      return { lastName: value || null };
    case "name":
      return splitContactName(value);
    case "email":
      return { email: value ? value.toLowerCase() : null };
    case "phone":
      return { phone: value || null };
    case "avatar":
      return { avatarUrl: value || null };
    default:
      return {};
  }
}
