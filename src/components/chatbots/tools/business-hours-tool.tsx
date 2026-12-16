"use client";

import { useMemo, useState } from "react";

import {
  deleteButtonClass,
  inputClass,
  labelClass,
  primaryButtonClass,
  smallButtonClass,
} from "@/components/flows/ui";
import {
  BUSINESS_DAY_KEYS,
  BUSINESS_DAY_LABELS,
  isValidDateKey,
  isValidTimeZone,
  normalizeBusinessHours,
  supportedTimeZones,
  type BusinessDayKey,
  type BusinessHoursConfig,
  type BusinessHoursRange,
} from "@/lib/business-hours";
import { toastSuccess } from "@/lib/toast";

function cloneConfig(config: BusinessHoursConfig): BusinessHoursConfig {
  const hours = {} as Record<BusinessDayKey, BusinessHoursRange[]>;
  for (const day of BUSINESS_DAY_KEYS) {
    hours[day] = config.hours[day].map((range) => ({ ...range }));
  }
  return { ...config, hours, holidays: [...config.holidays] };
}

export function BusinessHoursTool({
  botId,
  initialConfig,
  onSaved,
}: {
  botId: string;
  initialConfig: BusinessHoursConfig;
  onSaved?: (config: BusinessHoursConfig) => void;
}) {
  const initial = useMemo(() => cloneConfig(normalizeBusinessHours(initialConfig)), [
    initialConfig,
  ]);
  const [config, setConfig] = useState<BusinessHoursConfig>(() =>
    cloneConfig(initial),
  );
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    JSON.stringify(initial),
  );
  const [newHoliday, setNewHoliday] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const zones = useMemo(() => {
    const list = supportedTimeZones();
    return list.includes(config.timezone)
      ? list
      : [config.timezone, ...list];
  }, [config.timezone]);

  const dirty = JSON.stringify(config) !== savedSnapshot;

  function updateConfig(patch: Partial<BusinessHoursConfig>) {
    setConfig((current) => ({ ...current, ...patch }));
    setError(null);
  }

  function updateRanges(day: BusinessDayKey, ranges: BusinessHoursRange[]) {
    setConfig((current) => ({
      ...current,
      hours: { ...current.hours, [day]: ranges },
    }));
    setError(null);
  }

  function addRange(day: BusinessDayKey) {
    if (config.hours[day].length >= 8) return;
    updateRanges(day, [
      ...config.hours[day],
      { start: "09:00", end: "17:00" },
    ]);
  }

  function updateRange(
    day: BusinessDayKey,
    index: number,
    patch: Partial<BusinessHoursRange>,
  ) {
    updateRanges(
      day,
      config.hours[day].map((range, rangeIndex) =>
        rangeIndex === index ? { ...range, ...patch } : range,
      ),
    );
  }

  function removeRange(day: BusinessDayKey, index: number) {
    updateRanges(
      day,
      config.hours[day].filter((_, rangeIndex) => rangeIndex !== index),
    );
  }

  function useMyTimezone() {
    try {
      const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (zone && isValidTimeZone(zone)) {
        updateConfig({ timezone: zone });
      }
    } catch {
      /* keep current timezone */
    }
  }

  function addHoliday() {
    const value = newHoliday.trim();
    if (!value) return;
    if (!isValidDateKey(value)) {
      setError("Choose a valid holiday date.");
      return;
    }
    setError(null);
    setNewHoliday("");
    setConfig((current) => ({
      ...current,
      holidays: Array.from(new Set([...current.holidays, value])).sort(),
    }));
  }

  async function save() {
    if (saving) return;
    setError(null);

    if (!isValidTimeZone(config.timezone)) {
      setError("Choose a valid time zone.");
      return;
    }
    for (const day of BUSINESS_DAY_KEYS) {
      for (const range of config.hours[day]) {
        if (range.start === range.end) {
          setError(
            `${BUSINESS_DAY_LABELS[day]}: a range's start and end times must differ.`,
          );
          return;
        }
      }
    }

    setSaving(true);
    try {
      const response = await fetch(
        `/api/chatbots/${botId}/tools/business-hours`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(config),
        },
      );
      const data = (await response.json().catch(() => ({}))) as {
        businessHours?: BusinessHoursConfig;
        error?: string;
      };
      if (!response.ok || !data.businessHours) {
        throw new Error(data.error || "Could not save business hours.");
      }
      const saved = cloneConfig(normalizeBusinessHours(data.businessHours));
      setConfig(saved);
      setSavedSnapshot(JSON.stringify(saved));
      onSaved?.(saved);
      toastSuccess("Business hours saved.");
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Could not save business hours.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-4 rounded-xl border border-zinc-200 bg-zinc-50/60 p-4 sm:grid-cols-2 sm:items-end">
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            checked={config.enabled}
            onChange={(event) =>
              updateConfig({ enabled: event.target.checked })
            }
            disabled={saving}
            className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-brand-600"
          />
          <span>
            <span className="block text-sm font-semibold text-zinc-800">
              Use business hours
            </span>
            <span className="mt-0.5 block text-xs leading-relaxed text-zinc-500">
              When off, the chatbot is always open and{" "}
              <code>{"{is_open}"}</code> is <code>yes</code>.
            </span>
          </span>
        </label>

        <div>
          <label htmlFor="business-timezone" className={labelClass}>
            Time zone
          </label>
          <div className="flex gap-2">
            <select
              id="business-timezone"
              value={config.timezone}
              onChange={(event) =>
                updateConfig({ timezone: event.target.value })
              }
              disabled={saving}
              className={inputClass}
            >
              {zones.map((zone) => (
                <option key={zone} value={zone}>
                  {zone}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={useMyTimezone}
              disabled={saving}
              className={`${smallButtonClass} shrink-0`}
            >
              Use mine
            </button>
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-zinc-200">
        <div className="border-b border-zinc-200 bg-zinc-50/70 px-4 py-2.5">
          <h3 className="text-sm font-semibold text-zinc-800">
            Opening hours
          </h3>
          <p className="mt-0.5 text-xs text-zinc-500">
            A day with no ranges is closed all day. Use the same time in start
            and end only if you close for the whole day instead.
          </p>
        </div>
        <ul className="divide-y divide-zinc-200">
          {BUSINESS_DAY_KEYS.map((day) => {
            const ranges = config.hours[day];
            return (
              <li key={day} className="px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="w-24 shrink-0 pt-1.5 text-sm font-medium text-zinc-800">
                    {BUSINESS_DAY_LABELS[day]}
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    {ranges.length === 0 ? (
                      <p className="pt-1.5 text-xs text-zinc-400">
                        Closed all day
                      </p>
                    ) : (
                      ranges.map((range, index) => (
                        <div
                          key={`${day}-${index}`}
                          className="flex flex-wrap items-center gap-2"
                        >
                          <input
                            type="time"
                            value={range.start}
                            onChange={(event) =>
                              updateRange(day, index, {
                                start: event.target.value,
                              })
                            }
                            disabled={saving}
                            aria-label={`${BUSINESS_DAY_LABELS[day]} start time`}
                            className={`${inputClass} w-32`}
                          />
                          <span className="text-xs text-zinc-400">to</span>
                          <input
                            type="time"
                            value={range.end}
                            onChange={(event) =>
                              updateRange(day, index, {
                                end: event.target.value,
                              })
                            }
                            disabled={saving}
                            aria-label={`${BUSINESS_DAY_LABELS[day]} end time`}
                            className={`${inputClass} w-32`}
                          />
                          <button
                            type="button"
                            onClick={() => removeRange(day, index)}
                            disabled={saving}
                            className={deleteButtonClass}
                          >
                            Remove
                          </button>
                        </div>
                      ))
                    )}
                    <button
                      type="button"
                      onClick={() => addRange(day)}
                      disabled={saving || ranges.length >= 8}
                      className={smallButtonClass}
                    >
                      Add hours
                    </button>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4">
          <h3 className="text-sm font-semibold text-zinc-800">Holidays</h3>
          <p className="mt-0.5 text-xs leading-relaxed text-zinc-500">
            Specific dates that are closed all day (in the selected time zone).
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              type="date"
              value={newHoliday}
              onChange={(event) => {
                setNewHoliday(event.target.value);
                setError(null);
              }}
              disabled={saving}
              aria-label="Holiday date"
              className={inputClass}
            />
            <button
              type="button"
              onClick={addHoliday}
              disabled={saving || !newHoliday}
              className={`${smallButtonClass} shrink-0`}
            >
              Add holiday
            </button>
          </div>
          {config.holidays.length > 0 ? (
            <ul className="mt-3 flex flex-wrap gap-2">
              {config.holidays.map((date) => (
                <li
                  key={date}
                  className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white py-1 pl-3 pr-1 text-xs font-medium text-zinc-700 shadow-sm"
                >
                  <span>{date}</span>
                  <button
                    type="button"
                    onClick={() =>
                      setConfig((current) => ({
                        ...current,
                        holidays: current.holidays.filter(
                          (entry) => entry !== date,
                        ),
                      }))
                    }
                    disabled={saving}
                    aria-label={`Remove holiday ${date}`}
                    className={deleteButtonClass}
                  >
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-xs text-zinc-400">No holidays added.</p>
          )}
        </div>

        <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4">
          <label htmlFor="business-offline-message" className={labelClass}>
            Offline message (optional)
          </label>
          <textarea
            id="business-offline-message"
            value={config.offlineMessage}
            onChange={(event) =>
              updateConfig({ offlineMessage: event.target.value })
            }
            rows={5}
            maxLength={1000}
            disabled={saving}
            placeholder="We're currently offline. Leave a message and we'll reply when we're open."
            className={`${inputClass} resize-y`}
          />
          <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
            Shown in the widget while outside opening hours. Handoff and Talk to
            a human also tell the visitor the team will reply when open, and
            flows can branch on <code>{"{is_open}"}</code> (yes/no).
          </p>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
        >
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-zinc-400">
          {dirty ? "Unsaved changes" : "All changes saved"}
        </span>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || !dirty}
          className={primaryButtonClass}
        >
          {saving ? "Saving…" : "Save business hours"}
        </button>
      </div>
    </div>
  );
}
