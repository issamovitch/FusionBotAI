/**
 * Business hours for the widget (Tools → Business Hours).
 *
 * Stored on `Bot.businessHours` and evaluated with the configured IANA time
 * zone. The same helper powers the widget offline notice, Handoff messages and
 * the `{is_open}` system variable (yes/no).
 */

export const BUSINESS_DAY_KEYS = [
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
  "sun",
] as const;

export type BusinessDayKey = (typeof BUSINESS_DAY_KEYS)[number];

export const BUSINESS_DAY_LABELS: Record<BusinessDayKey, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

export type BusinessHoursRange = {
  start: string;
  end: string;
};

export type BusinessHoursConfig = {
  enabled: boolean;
  timezone: string;
  hours: Record<BusinessDayKey, BusinessHoursRange[]>;
  /** Specific dates closed in the configured time zone (YYYY-MM-DD). */
  holidays: string[];
  /** Optional message shown in the widget while closed. */
  offlineMessage: string;
};

export const DEFAULT_BUSINESS_HOURS: BusinessHoursConfig = {
  enabled: false,
  timezone: "UTC",
  hours: {
    mon: [],
    tue: [],
    wed: [],
    thu: [],
    fri: [],
    sat: [],
    sun: [],
  },
  holidays: [],
  offlineMessage: "",
};

export const OFFLINE_HANDOFF_MESSAGE =
  "Our team is currently offline. We've received your request and will reply when we're open.";

const TIME_PATTERN = /^([01]\d|2[0-3]):([0-5]\d)$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MAX_RANGES_PER_DAY = 8;
const MAX_HOLIDAYS = 200;
const MAX_OFFLINE_MESSAGE = 1000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function isValidTimeZone(value: string): boolean {
  if (!value.trim()) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function parseTimeToMinutes(value: string): number | null {
  const match = TIME_PATTERN.exec(value.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function isValidDateKey(value: string): boolean {
  if (!DATE_PATTERN.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

function normalizeRanges(input: unknown): BusinessHoursRange[] {
  if (!Array.isArray(input)) return [];
  const ranges: BusinessHoursRange[] = [];
  for (const entry of input) {
    if (!isRecord(entry)) continue;
    const start = typeof entry.start === "string" ? entry.start.trim() : "";
    const end = typeof entry.end === "string" ? entry.end.trim() : "";
    if (parseTimeToMinutes(start) === null || parseTimeToMinutes(end) === null) {
      continue;
    }
    if (start === end) continue;
    ranges.push({ start, end });
    if (ranges.length >= MAX_RANGES_PER_DAY) break;
  }
  return ranges.sort(
    (a, b) =>
      (parseTimeToMinutes(a.start) ?? 0) - (parseTimeToMinutes(b.start) ?? 0),
  );
}

export function normalizeBusinessHours(input: unknown): BusinessHoursConfig {
  let raw: unknown = input;
  if (typeof input === "string") {
    try {
      raw = JSON.parse(input);
    } catch {
      raw = null;
    }
  }
  if (!isRecord(raw)) {
    return {
      ...DEFAULT_BUSINESS_HOURS,
      hours: { ...DEFAULT_BUSINESS_HOURS.hours },
      holidays: [],
    };
  }

  const timezoneValue =
    typeof raw.timezone === "string" ? raw.timezone.trim() : "";
  const timezone = isValidTimeZone(timezoneValue) ? timezoneValue : "UTC";
  const rawHours = isRecord(raw.hours) ? raw.hours : {};
  const hours = {} as Record<BusinessDayKey, BusinessHoursRange[]>;
  for (const day of BUSINESS_DAY_KEYS) {
    hours[day] = normalizeRanges(rawHours[day]);
  }

  const holidays = Array.isArray(raw.holidays)
    ? Array.from(
        new Set(
          raw.holidays.filter(
            (value): value is string =>
              typeof value === "string" && isValidDateKey(value.trim()),
          ),
        ),
      ).sort()
    : [];

  return {
    enabled: raw.enabled === true,
    timezone,
    hours,
    holidays: holidays.slice(0, MAX_HOLIDAYS),
    offlineMessage:
      typeof raw.offlineMessage === "string"
        ? raw.offlineMessage.trim().slice(0, MAX_OFFLINE_MESSAGE)
        : "",
  };
}

export type BusinessHoursStatus = {
  isOpen: boolean;
  /** Whether business hours are switched on at all. */
  enabled: boolean;
  reason: "disabled" | "open" | "outside" | "holiday" | "closed_day";
  dateKey: string | null;
  weekday: BusinessDayKey | null;
};

const WEEKDAY_BY_INDEX: BusinessDayKey[] = [
  "sun",
  "mon",
  "tue",
  "wed",
  "thu",
  "fri",
  "sat",
];

function zonedParts(date: Date, timeZone: string): {
  year: number;
  month: number;
  day: number;
  weekday: BusinessDayKey;
  hour: number;
  minute: number;
} {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
  }
  const parts = formatter.formatToParts(date);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") map[part.type] = part.value;
  }
  const weekdayShort = (map.weekday ?? "Sun").slice(0, 3).toLowerCase();
  const weekday = WEEKDAY_BY_INDEX.find(
    (_, index) => ["sun", "mon", "tue", "wed", "thu", "fri", "sat"][index] === weekdayShort,
  ) ?? "sun";
  const rawHour = Number(map.hour ?? "0");
  return {
    year: Number(map.year ?? "1970"),
    month: Number(map.month ?? "01"),
    day: Number(map.day ?? "01"),
    weekday,
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(map.minute ?? "0"),
  };
}

function previousDayKey(day: BusinessDayKey): BusinessDayKey {
  const index = BUSINESS_DAY_KEYS.indexOf(day);
  return BUSINESS_DAY_KEYS[(index + 6) % 7] ?? day;
}

function rangeContains(
  range: BusinessHoursRange,
  minutes: number,
  overnightTail: boolean,
): boolean {
  const start = parseTimeToMinutes(range.start);
  const end = parseTimeToMinutes(range.end);
  if (start === null || end === null) return false;
  if (end > start) {
    return !overnightTail && minutes >= start && minutes < end;
  }
  // Overnight range (e.g. 22:00 → 02:00). `overnightTail` checks the part
  // that spills into the next day.
  return overnightTail ? minutes < end : minutes >= start;
}

export function businessHoursStatus(
  input: unknown,
  now: Date = new Date(),
): BusinessHoursStatus {
  const config = normalizeBusinessHours(input);
  if (!config.enabled) {
    return {
      isOpen: true,
      enabled: false,
      reason: "disabled",
      dateKey: null,
      weekday: null,
    };
  }

  const parts = zonedParts(now, config.timezone);
  const dateKey = `${String(parts.year).padStart(4, "0")}-${String(
    parts.month,
  ).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;

  if (config.holidays.includes(dateKey)) {
    return {
      isOpen: false,
      enabled: true,
      reason: "holiday",
      dateKey,
      weekday: parts.weekday,
    };
  }

  const minutes = parts.hour * 60 + parts.minute;
  const todayRanges = config.hours[parts.weekday];
  const openToday = todayRanges.some((range) =>
    rangeContains(range, minutes, false),
  );
  const previousRanges = config.hours[previousDayKey(parts.weekday)];
  const openFromPrevious = previousRanges.some((range) => {
    const start = parseTimeToMinutes(range.start);
    const end = parseTimeToMinutes(range.end);
    return start !== null && end !== null && end < start
      ? rangeContains(range, minutes, true)
      : false;
  });

  const open = openToday || openFromPrevious;
  if (todayRanges.length === 0 && !open) {
    return {
      isOpen: false,
      enabled: true,
      reason: "closed_day",
      dateKey,
      weekday: parts.weekday,
    };
  }
  return {
    isOpen: open,
    enabled: true,
    reason: open ? "open" : "outside",
    dateKey,
    weekday: parts.weekday,
  };
}

/** Adds the "team will reply when open" note to a Handoff message. */
export function handoffMessageWithOfflineNotice(
  message: string,
  isOpen: boolean,
): string {
  if (isOpen) return message;
  const trimmed = message.trim();
  if (!trimmed) return OFFLINE_HANDOFF_MESSAGE;
  if (trimmed.includes(OFFLINE_HANDOFF_MESSAGE)) return trimmed;
  return `${trimmed}\n\n${OFFLINE_HANDOFF_MESSAGE}`;
}

export const TIMEZONE_FALLBACKS = [
  "UTC",
  "Europe/London",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Madrid",
  "Europe/Rome",
  "Europe/Amsterdam",
  "Africa/Cairo",
  "Asia/Dubai",
  "Asia/Riyadh",
  "Asia/Karachi",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Toronto",
  "America/Sao_Paulo",
] as const;

export function supportedTimeZones(): string[] {
  try {
    const intl = Intl as unknown as {
      supportedValuesOf?: (key: string) => string[];
    };
    if (typeof intl.supportedValuesOf === "function") {
      const list = intl.supportedValuesOf("timeZone");
      if (Array.isArray(list) && list.length > 0) {
        return list.includes("UTC") ? list : ["UTC", ...list];
      }
    }
  } catch {
    /* fall through */
  }
  return [...TIMEZONE_FALLBACKS];
}
