/**
 * Value validation shared by AI trigger parameters, the Update contact node
 * and custom attributes.
 *
 * Values are always stored as strings; the type decides what is accepted and
 * how the value is normalised.
 */

import type { FlowParameterType } from "@/lib/flows/types";
import { VARIABLE_NAME_PATTERN } from "@/lib/flows/variables";

export type ValueValidation =
  | { ok: true; value: string }
  | { ok: false; error: string };

const MAX_TEXT = 2_000;
const MAX_NAME = 120;
const MAX_EMAIL = 254;

function failure(error: string): ValueValidation {
  return { ok: false, error };
}

function isValidIsoDate(value: string): boolean {
  const match = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;

  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

export function validateParameterValue(
  type: FlowParameterType,
  raw: string,
): ValueValidation {
  const value = raw.trim();
  if (!value) return failure("This value is required.");

  switch (type) {
    case "text": {
      if (value.length > MAX_TEXT) {
        return failure(`Keep this under ${MAX_TEXT} characters.`);
      }
      return { ok: true, value };
    }

    case "name": {
      const name = value.replace(/\s+/g, " ");
      if (name.length > MAX_NAME) {
        return failure(`Keep this name under ${MAX_NAME} characters.`);
      }
      if (!/^[\p{L}\p{M} .'-]+$/u.test(name) || !/\p{L}/u.test(name)) {
        return failure("Enter a name using letters.");
      }
      return { ok: true, value: name };
    }

    case "email": {
      if (value.length > MAX_EMAIL) return failure("That email is too long.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
        return failure("Enter a valid email address.");
      }
      return { ok: true, value: value.toLowerCase() };
    }

    case "phone": {
      if (!/^[0-9+().\-\s]+$/.test(value)) {
        return failure("Enter a valid phone number.");
      }
      const digits = value.replace(/\D/g, "");
      if (digits.length < 6 || digits.length > 20) {
        return failure("Enter a valid phone number.");
      }
      return { ok: true, value };
    }

    case "number": {
      if (!/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(value)) {
        return failure("Enter a number.");
      }
      if (!Number.isFinite(Number(value))) return failure("Enter a number.");
      return { ok: true, value };
    }

    case "date": {
      if (!isValidIsoDate(value)) {
        return failure("Use the date format YYYY-MM-DD.");
      }
      return { ok: true, value };
    }

    default:
      return failure("Unknown parameter type.");
  }
}

/** Builder inputs use `{key}` placeholders, so keys must be identifiers. */
export function isValidVariableName(value: string): boolean {
  return VARIABLE_NAME_PATTERN.test(value);
}
