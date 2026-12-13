"use client";

import { IconTrash } from "@/components/ui/icons";
import { BlockEditor } from "@/components/workflows/block-editor";
import {
  Field,
  inputClass,
  smallButtonClass,
} from "@/components/workflows/ui";
import { VariablePicker } from "@/components/workflows/variable-picker";
import type { WorkflowBlock } from "@/lib/blocks/schema";import {
  OPERATORS,
  OPERATOR_LABELS,
  STEP_TYPE_META,
  operatorNeedsValue,
  stepLabel,
  type BuilderAttribute,
  type DraftStep,
  type WorkflowSibling,
} from "@/lib/workflows/builder";
import type {
  AskSaveTarget,
  AskStepConfig,
  ConditionOperator,
  ConditionRule,
  StepBranches,
} from "@/lib/workflows/types";

const NUMBER_PATTERN = "^-?\\d+(\\.\\d+)?$";

type AskUiType = "text" | "name" | "email" | "phone" | "number" | "custom";

function askTypeOf(config: AskStepConfig): AskUiType {
  if (config.type === "custom") {
    return config.pattern === NUMBER_PATTERN ? "number" : "custom";
  }
  return (config.type ?? "text") as AskUiType;
}

function saveTargetValue(target: AskSaveTarget | undefined): string {
  if (!target || target.type === "variable") return "variable";
  if (target.type === "contact_field") return `contact:${target.field}`;
  return `attribute:${target.attributeId}`;
}

function parseSaveTarget(value: string): AskSaveTarget {
  if (value.startsWith("contact:")) {
    return {
      type: "contact_field",
      field: value.slice("contact:".length) as
        | "firstName"
        | "lastName"
        | "email"
        | "phone",
    };
  }
  if (value.startsWith("attribute:")) {
    return { type: "attribute", attributeId: value.slice("attribute:".length) };
  }
  return { type: "variable" };
}

function rulesOf(step: DraftStep): ConditionRule[] {
  return step.branches?.rules ?? [];
}

export function StepInspector({
  step,
  index,
  isEntry,
  steps,
  siblings,
  attributes,
  variables,
  issues,
  onChange,
  onDelete,
  onDuplicate,
  onMakeEntry,
}: {
  step: DraftStep;
  index: number;
  isEntry: boolean;
  steps: DraftStep[];
  siblings: WorkflowSibling[];
  attributes: BuilderAttribute[];
  variables: string[];
  issues: string[];
  onChange: (next: DraftStep) => void;
  onDelete: () => void;
  onDuplicate: () => void;
  onMakeEntry: () => void;
}) {
  const config = step.config;
  const meta = STEP_TYPE_META[step.type];

  function patchConfig(patch: Record<string, unknown>) {
    onChange({ ...step, config: { ...config, ...patch } });
  }

  function patchBranches(branches: StepBranches) {
    onChange({ ...step, branches });
  }

  function setAskType(type: AskUiType) {
    if (type === "number") {
      patchConfig({ type: "custom", pattern: NUMBER_PATTERN });
      return;
    }
    if (type === "custom") {
      patchConfig({ type: "custom", pattern: String(config.pattern ?? "") });
      return;
    }
    patchConfig({ type, pattern: undefined });
  }

  const askConfig = config as AskStepConfig;
  const askType = askTypeOf(askConfig);
  const rules = rulesOf(step);

  const targetOptions = steps.map((entry) => ({
    key: entry.key,
    label: stepLabel(entry),
  }));

  function updateRule(index: number, patch: Partial<ConditionRule>) {
    const next = rules.map((rule, i) =>
      i === index ? { ...rule, ...patch } : rule,
    );
    patchBranches({ ...step.branches, rules: next });
  }

  function addRule() {
    patchBranches({
      ...step.branches,
      rules: [
        ...rules,
        {
          variable: variables[0] ?? "",
          operator: "equals",
          value: "",
          next: "",
        },
      ],
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span
            className={`inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide ring-1 ${meta.chip}`}
          >
            {meta.label}
          </span>
          <p className="mt-1 truncate text-sm font-semibold text-zinc-900">
            {stepLabel(step)}
          </p>
          <p className="text-[11px] text-zinc-500">
            Step {index + 1}
            {isEntry ? " · starting step" : ""}
          </p>
        </div>
        <button
          type="button"
          onClick={onDelete}
          aria-label="Delete step"
          className="shrink-0 rounded-lg border border-zinc-300 p-1.5 text-zinc-500 transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"
        >
          <IconTrash />
        </button>
      </div>

      {issues.length > 0 ? (
        <ul className="space-y-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
          {issues.map((issue) => (
            <li key={issue}>• {issue}</li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {!isEntry ? (
          <button type="button" className={smallButtonClass} onClick={onMakeEntry}>
            Make starting step
          </button>
        ) : null}
        <button type="button" className={smallButtonClass} onClick={onDuplicate}>
          Duplicate
        </button>
      </div>

      {step.type === "message" ? (
        <div className="space-y-3">
          <Field
            label="Plain-text fallback"
            hint="Used for previews and search. What visitors see is built from the blocks below."
          >
            <textarea
              value={String(config.text ?? "")}
              onChange={(event) => patchConfig({ text: event.target.value })}
              rows={2}
              placeholder="Optional plain text"
              className={inputClass}
            />
          </Field>

          <BlockEditor
            blocks={
              (Array.isArray(config.blocks)
                ? config.blocks
                : []) as WorkflowBlock[]
            }
            workflows={siblings}
            variables={variables}
            onChange={(blocks) => patchConfig({ blocks })}
          />
        </div>
      ) : null}

      {step.type === "ask" ? (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <Field
              label="Save answer to variable"
              hint="Letters, digits and underscores."
            >
              <input
                value={String(config.field ?? "")}
                onChange={(event) => patchConfig({ field: event.target.value })}
                placeholder="email"
                className={inputClass}
              />
            </Field>
            <Field label="Answer type">
              <select
                value={askType}
                onChange={(event) =>
                  setAskType(event.target.value as AskUiType)
                }
                className={inputClass}
              >
                <option value="text">Text</option>
                <option value="name">Name</option>
                <option value="email">Email</option>
                <option value="phone">Phone</option>
                <option value="number">Number</option>
                <option value="custom">Custom regex</option>
              </select>
            </Field>
          </div>

          {askType === "custom" ? (
            <Field
              label="Validation regex"
              hint="The answer must match this pattern."
            >
              <input
                value={String(config.pattern ?? "")}
                onChange={(event) => patchConfig({ pattern: event.target.value })}
                placeholder="^[A-Z]{2}-\\d{4}$"
                className={`${inputClass} font-mono text-xs`}
              />
            </Field>
          ) : null}

          <Field label="Question">
            <div className="space-y-1">
              <textarea
                value={String(config.prompt ?? "")}
                onChange={(event) => patchConfig({ prompt: event.target.value })}
                rows={2}
                placeholder="What's your email address?"
                className={inputClass}
              />
              <div className="flex justify-end">
                <VariablePicker
                  variables={variables}
                  onPick={(token) =>
                    patchConfig({ prompt: `${config.prompt ?? ""}${token}` })
                  }
                />
              </div>
            </div>
          </Field>

          <div className="grid gap-2 sm:grid-cols-2">
            <Field
              label="Error message"
              hint="Shown when the answer is invalid."
            >
              <input
                value={String(config.errorMessage ?? "")}
                onChange={(event) =>
                  patchConfig({ errorMessage: event.target.value })
                }
                placeholder="Please enter a valid email."
                className={inputClass}
              />
            </Field>
            <Field label="Retry prompt" hint="Short re-ask after an error.">
              <input
                value={String(config.retryPrompt ?? "")}
                onChange={(event) =>
                  patchConfig({ retryPrompt: event.target.value })
                }
                placeholder="Try again:"
                className={inputClass}
              />
            </Field>
          </div>

          <Field label="Also save to contact">
            <select
              value={saveTargetValue(askConfig.saveTo)}
              onChange={(event) =>
                patchConfig({ saveTo: parseSaveTarget(event.target.value) })
              }
              className={inputClass}
            >
              <option value="variable">Only the variable</option>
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
      ) : null}

      {step.type === "condition" ? (
        <div className="space-y-3">
          <p className="text-[11px] leading-4 text-zinc-500">
            Branches are checked in order; the first match wins. Connect each
            branch on the canvas or pick its target below.
          </p>

          {rules.length === 0 ? (
            <p className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 py-3 text-center text-xs text-zinc-500">
              No branches yet.
            </p>
          ) : null}

          {rules.map((rule, ruleIndex) => (
            <div
              key={ruleIndex}
              className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50/70 p-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wide text-zinc-500">
                  Branch {ruleIndex + 1}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    patchBranches({
                      ...step.branches,
                      rules: rules.filter((_, i) => i !== ruleIndex),
                    })
                  }
                  className="text-[11px] font-semibold text-red-600"
                >
                  Remove
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <input
                  value={rule.variable}
                  onChange={(event) =>
                    updateRule(ruleIndex, { variable: event.target.value })
                  }
                  placeholder="variable"
                  list="workflow-variable-options"
                  className={inputClass}
                />
                <select
                  value={rule.operator}
                  onChange={(event) =>
                    updateRule(ruleIndex, {
                      operator: event.target.value as ConditionOperator,
                    })
                  }
                  className={inputClass}
                >
                  {OPERATORS.map((operator) => (
                    <option key={operator} value={operator}>
                      {OPERATOR_LABELS[operator]}
                    </option>
                  ))}
                </select>
              </div>

              {operatorNeedsValue(rule.operator) ? (
                <input
                  value={rule.value ?? ""}
                  onChange={(event) =>
                    updateRule(ruleIndex, { value: event.target.value })
                  }
                  placeholder="Compare with…"
                  className={inputClass}
                />
              ) : null}

              <Field label="Goes to">
                <select
                  value={rule.next}
                  onChange={(event) =>
                    updateRule(ruleIndex, { next: event.target.value })
                  }
                  className={inputClass}
                >
                  <option value="">Not connected</option>
                  {targetOptions.map((option) => (
                    <option key={option.key} value={option.key}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          ))}

          <button type="button" className={smallButtonClass} onClick={addRule}>
            + Add branch
          </button>

          <Field label="Else (no branch matched)">
            <select
              value={step.branches?.else ?? ""}
              onChange={(event) =>
                patchBranches({
                  ...step.branches,
                  else: event.target.value || undefined,
                })
              }
              className={inputClass}
            >
              <option value="">Not connected</option>
              {targetOptions.map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
            </select>
          </Field>

          <datalist id="workflow-variable-options">
            {variables.map((variable) => (
              <option key={variable} value={variable} />
            ))}
          </datalist>
        </div>
      ) : null}

      {step.type === "message" || step.type === "ask" ? (
        <Field
          label="Next step"
          hint="What runs after this step. Connect it on the canvas too."
        >
          <select
            value={step.nextKey ?? ""}
            onChange={(event) =>
              onChange({ ...step, nextKey: event.target.value || null })
            }
            className={inputClass}
          >
            <option value="">Not connected</option>
            {targetOptions
              .filter((option) => option.key !== step.key)
              .map((option) => (
                <option key={option.key} value={option.key}>
                  {option.label}
                </option>
              ))}
          </select>
        </Field>
      ) : null}

      {step.type === "goto" ? (
        <Field
          label="Continue in workflow"
          hint="The visitor's current run ends and the other workflow starts."
        >
          <select
            value={String(config.workflowId ?? "")}
            onChange={(event) => patchConfig({ workflowId: event.target.value })}
            className={inputClass}
          >
            <option value="">Choose a workflow…</option>
            {siblings.map((sibling) => (
              <option key={sibling.id} value={sibling.id}>
                {sibling.name}
              </option>
            ))}
          </select>
        </Field>
      ) : null}

      {step.type === "end" ? (
        <Field
          label="Closing message (optional)"
          hint="Sent right before the conversation ends."
        >
          <div className="space-y-1">
            <textarea
              value={String(config.text ?? "")}
              onChange={(event) => patchConfig({ text: event.target.value })}
              rows={3}
              placeholder="Thanks! Someone will contact you shortly."
              className={inputClass}
            />
            <div className="flex justify-end">
              <VariablePicker
                variables={variables}
                onPick={(token) =>
                  patchConfig({ text: `${config.text ?? ""}${token}` })
                }
              />
            </div>
          </div>
        </Field>
      ) : null}
    </div>
  );
}
