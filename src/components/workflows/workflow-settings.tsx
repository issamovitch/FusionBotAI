"use client";

import { IconTrash } from "@/components/ui/icons";
import {
  Field,
  SectionTitle,
  Toggle,
  inputClass,
  smallButtonClass,
} from "@/components/workflows/ui";
import type {
  BuilderAttribute,
  WorkflowSettings,
} from "@/lib/workflows/builder";
import type { RequiredField } from "@/lib/workflows/required-fields";
import type {
  AskSaveTarget,
  ContactFieldName,
} from "@/lib/workflows/types";

const FIELD_TYPES: { value: NonNullable<RequiredField["type"]>; label: string }[] =
  [
    { value: "text", label: "Text" },
    { value: "name", label: "Name" },
    { value: "email", label: "Email" },
    { value: "phone", label: "Phone" },
    { value: "number", label: "Number" },
    { value: "custom", label: "Custom regex" },
  ];

function saveValue(target: AskSaveTarget | undefined): string {
  if (!target || target.type === "variable") return "";
  if (target.type === "contact_field") return `contact:${target.field}`;
  return `attribute:${target.attributeId}`;
}

function parseSaveTarget(value: string): AskSaveTarget | undefined {
  if (!value) return undefined;
  if (value.startsWith("contact:")) {
    return {
      type: "contact_field",
      field: value.slice("contact:".length) as ContactFieldName,
    };
  }
  return { type: "attribute", attributeId: value.slice("attribute:".length) };
}

function uniqueName(fields: RequiredField[]): string {
  for (let index = 1; index < 100; index += 1) {
    const candidate = `field_${index}`;
    if (!fields.some((field) => field.name === candidate)) return candidate;
  }
  return `field_${Date.now()}`;
}

export function RequiredFieldsEditor({
  fields,
  attributes,
  onChange,
}: {
  fields: RequiredField[];
  attributes: BuilderAttribute[];
  onChange: (fields: RequiredField[]) => void;
}) {
  function update(index: number, patch: Partial<RequiredField>) {
    onChange(fields.map((field, i) => (i === index ? { ...field, ...patch } : field)));
  }

  return (
    <div className="space-y-2">
      {fields.length === 0 ? (
        <p className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 py-3 text-center text-xs text-zinc-500">
          Nothing required. The flow starts as soon as it is triggered.
        </p>
      ) : null}

      {fields.map((field, index) => (
        <div
          key={index}
          className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-2.5"
        >
          <div className="flex items-center gap-2">
            <input
              value={field.name}
              onChange={(event) => update(index, { name: event.target.value })}
              placeholder="variable_name"
              className={`${inputClass} font-mono text-xs`}
            />
            <select
              value={field.type ?? "text"}
              onChange={(event) =>
                update(index, {
                  type: event.target.value as NonNullable<RequiredField["type"]>,
                })
              }
              className={inputClass}
            >
              {FIELD_TYPES.map((type) => (
                <option key={type.value} value={type.value}>
                  {type.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              aria-label="Remove required field"
              onClick={() => onChange(fields.filter((_, i) => i !== index))}
              className="shrink-0 rounded-md p-1.5 text-zinc-400 transition hover:bg-red-50 hover:text-red-600"
            >
              <IconTrash />
            </button>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Question">
              <input
                value={field.prompt ?? ""}
                onChange={(event) => update(index, { prompt: event.target.value })}
                placeholder="What's your order number?"
                className={inputClass}
              />
            </Field>
            <Field
              label="Description for the AI"
              hint="Helps the AI find this value in the conversation."
            >
              <input
                value={field.description ?? ""}
                onChange={(event) =>
                  update(index, { description: event.target.value })
                }
                placeholder="The customer's order number"
                className={inputClass}
              />
            </Field>
          </div>

          {field.type === "custom" ? (
            <Field label="Validation regex">
              <input
                value={field.pattern ?? ""}
                onChange={(event) => update(index, { pattern: event.target.value })}
                placeholder="^\\d{6}$"
                className={`${inputClass} font-mono text-xs`}
              />
            </Field>
          ) : null}

          <div className="grid gap-2 sm:grid-cols-2">
            <Field label="Error message">
              <input
                value={field.errorMessage ?? ""}
                onChange={(event) =>
                  update(index, { errorMessage: event.target.value })
                }
                placeholder="That doesn't look right."
                className={inputClass}
              />
            </Field>
            <Field label="Retry prompt">
              <input
                value={field.retryPrompt ?? ""}
                onChange={(event) =>
                  update(index, { retryPrompt: event.target.value })
                }
                placeholder="Try again:"
                className={inputClass}
              />
            </Field>
          </div>

          <Field label="Also save to contact">
            <select
              value={saveValue(field.saveTo)}
              onChange={(event) =>
                update(index, { saveTo: parseSaveTarget(event.target.value) })
              }
              className={inputClass}
            >
              <option value="">Only the variable</option>
              <option value="contact:firstName">Contact · First name</option>
              <option value="contact:lastName">Contact · Last name</option>
              <option value="contact:email">Contact · Email</option>
              <option value="contact:phone">Contact · Phone</option>
              {attributes.map((attribute) => (
                <option key={attribute.id} value={`attribute:${attribute.id}`}>
                  Attribute · {attribute.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      ))}

      <button
        type="button"
        className={smallButtonClass}
        onClick={() =>
          onChange([
            ...fields,
            { name: uniqueName(fields), type: "text", prompt: "" },
          ])
        }
      >
        + Add required field
      </button>
    </div>
  );
}

/** Name and active state, shown when no node is selected. */
export function WorkflowDetailsForm({
  value,
  onChange,
}: {
  value: WorkflowSettings;
  onChange: (patch: Partial<WorkflowSettings>) => void;
}) {
  return (
    <div className="space-y-4">
      <Field label="Workflow name">
        <input
          value={value.name}
          onChange={(event) => onChange({ name: event.target.value })}
          maxLength={80}
          placeholder="Book a demo"
          className={inputClass}
        />
      </Field>

      <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-2">
        <div>
          <p className="text-xs font-semibold text-zinc-700">Active</p>
          <p className="text-[11px] leading-4 text-zinc-500">
            Inactive flows never trigger, even after saving.
          </p>
        </div>
        <Toggle
          checked={value.active}
          onChange={(active) => onChange({ active })}
          label="Workflow active"
        />
      </div>

      <p className="rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px] leading-4 text-zinc-600">
        The trigger (when this flow starts) is edited on the{" "}
        <span className="font-semibold text-zinc-800">Start</span> node.
      </p>
    </div>
  );
}

/** Trigger and required fields, shown when the Start node is selected. */
export function TriggerSettingsForm({
  value,
  attributes,
  onChange,
}: {
  value: WorkflowSettings;
  attributes: BuilderAttribute[];
  onChange: (patch: Partial<WorkflowSettings>) => void;
}) {
  return (
    <div className="space-y-4">
      <Field
        label="When does this flow start?"
        hint="Conversation start answers the first message. Keyword replies without calling the AI. AI intent lets the AI recognise the request."
      >
        <select
          value={value.triggerType}
          onChange={(event) =>
            onChange({
              triggerType: event.target.value as WorkflowSettings["triggerType"],
            })
          }
          className={inputClass}
        >
          <option value="conversation_start">Conversation start</option>
          <option value="intent">AI intent</option>
          <option value="keyword">Keyword</option>
        </select>
      </Field>

      {value.triggerType === "intent" ? (
        <Field
          label="Intent description"
          hint="One or two sentences in the visitor's own words. Be specific and distinct from your other flows — the AI compares it with every other intent."
        >
          <textarea
            value={value.triggerDescription}
            onChange={(event) =>
              onChange({ triggerDescription: event.target.value })
            }
            rows={3}
            maxLength={500}
            placeholder="The visitor asks to book a demo, request a meeting or talk to sales."
            className={inputClass}
          />
        </Field>
      ) : null}

      {value.triggerType === "keyword" ? (
        <div className="space-y-2">
          <Field
            label="Keywords"
            hint="Answers instantly without calling the AI. Press Enter to add."
          >
            <input
              placeholder="pricing"
              className={inputClass}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                const typed = event.currentTarget.value.trim();
                if (!typed) return;

                const parts = (typed.includes(",") ? typed.split(",") : [typed])
                  .map((part) => part.trim().slice(0, 80))
                  .filter(Boolean);
                if (parts.length === 0) return;

                onChange({
                  keywords: Array.from(
                    new Set([...value.keywords, ...parts]),
                  ).slice(0, 50),
                });
                event.currentTarget.value = "";
              }}
            />
          </Field>

          {value.keywords.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {value.keywords.map((keyword) => (
                <span
                  key={keyword}
                  className="inline-flex items-center gap-1 rounded-full bg-brand-50 px-2 py-0.5 text-[11px] font-semibold text-brand-700 ring-1 ring-brand-200"
                >
                  {keyword}
                  <button
                    type="button"
                    aria-label={`Remove ${keyword}`}
                    onClick={() =>
                      onChange({
                        keywords: value.keywords.filter(
                          (entry) => entry !== keyword,
                        ),
                      })
                    }
                    className="text-brand-500 hover:text-brand-800"
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          ) : (
            <p className="text-[11px] text-zinc-500">No keywords yet.</p>
          )}

          <Field label="Matching">
            <select
              value={value.keywordMode}
              onChange={(event) =>
                onChange({
                  keywordMode: event.target.value as WorkflowSettings["keywordMode"],
                })
              }
              className={inputClass}
            >
              <option value="contains">Contains the keyword</option>
              <option value="exact">Exact message only</option>
            </select>
          </Field>
        </div>
      ) : null}

      {value.triggerType === "conversation_start" ? (
        <p className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] leading-4 text-sky-800">
          Runs on the visitor&apos;s first message. Only one active workflow
          should use this trigger.
        </p>
      ) : null}

      <div className="border-t border-zinc-200 pt-3">
        <SectionTitle title="Required fields" />
        <p className="mb-2 text-[11px] leading-4 text-zinc-500">
          Collected one by one before the flow starts. The AI also fills them
          from what the visitor already said.
        </p>
        <RequiredFieldsEditor
          fields={value.requiredFields}
          attributes={attributes}
          onChange={(requiredFields) => onChange({ requiredFields })}
        />
      </div>
    </div>
  );
}
