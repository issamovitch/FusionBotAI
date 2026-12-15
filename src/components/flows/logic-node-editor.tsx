"use client";

import { useState } from "react";

import { VariablePicker } from "@/components/flows/variable-picker";
import { InsertVariable, appendVariable } from "@/components/flows/variable-insert";
import type { PickerProps } from "@/components/flows/button-editor";
import {
  inputClass,
  labelClass,
  smallButtonClass,
} from "@/components/flows/ui";
import { IconPlus, IconRefresh, IconTrash } from "@/components/ui/icons";
import { FLOW_NODE_META } from "@/lib/flows/nodes";
import {
  AI_FIELD_TYPES,
  AI_FIELD_TYPE_LABELS,
  API_METHODS,
  aiNodeConfigSchema,
  readAiNodeConfig,
  readApiRequestConfig,
  readSetVariableConfig,
  setVariableNodeConfigSchema,
  type AiNodeField,
  type ApiHeader,
  type ApiMapping,
} from "@/lib/flows/logic-config";
import {
  CONDITION_OPERATORS,
  CONDITION_OPERATOR_LABELS,
  flowTargetValue,
  operatorNeedsOperand,
  type ConditionOperator,
  type ConditionRule,
  type FlowOption,
  type FlowStepBranches,
  type FlowStepSnapshot,
} from "@/lib/flows/types";

type Props = PickerProps & {
  step: FlowStepSnapshot;
  steps: FlowStepSnapshot[];
  flows: FlowOption[];
  currentFlowId?: string;
  onChange: (step: FlowStepSnapshot) => void;
};

function newRuleId(): string {
  return `rule_${Math.random().toString(36).slice(2, 10)}`;
}

function stepLabel(step: FlowStepSnapshot): string {
  return `${FLOW_NODE_META[step.type].label} · ${step.key.slice(-6)}`;
}

function TargetSelect({
  value,
  steps,
  flows,
  currentFlowId,
  currentKey,
  onChange,
  label,
}: {
  value: string;
  steps: FlowStepSnapshot[];
  flows: FlowOption[];
  currentFlowId?: string;
  currentKey: string;
  onChange: (value: string) => void;
  label: string;
}) {
  const otherFlows = flows.filter((flow) => flow.id !== currentFlowId);

  return (
    <select
      value={value}
      onChange={(event) => onChange(event.target.value)}
      aria-label={label}
      className={`${inputClass} !py-1 text-[11px]`}
    >
      <option value="">End the flow here</option>
      <option value="__divider_nodes__" disabled>
        ==============
      </option>
      {steps
        .filter((step) => step.key !== currentKey)
        .map((step) => (
          <option key={step.key} value={step.key}>
            Node: {stepLabel(step)}
          </option>
        ))}
      {otherFlows.length > 0 ? (
        <>
          <option value="__divider_flows__" disabled>
            ==============
          </option>
          {otherFlows.map((flow) => (
            <option key={flow.id} value={flowTargetValue(flow.id)}>
              Flow: {flow.name}
              {flow.active ? "" : " (inactive)"}
            </option>
          ))}
        </>
      ) : null}
    </select>
  );
}

function ConditionNodeEditor({
  step,
  steps,
  flows,
  currentFlowId,
  onChange,
  ...picker
}: Props) {
  const branches: FlowStepBranches = step.branches ?? {};
  const rules = branches.rules ?? [];

  function updateBranches(next: FlowStepBranches) {
    onChange({ ...step, branches: next });
  }

  function setRules(next: ConditionRule[]) {
    updateBranches({ ...branches, rules: next });
  }

  function updateRule(index: number, next: ConditionRule) {
    setRules(rules.map((rule, i) => (i === index ? next : rule)));
  }

  return (
    <div className="space-y-3">
      {rules.map((rule, index) => {
        const needsOperand = operatorNeedsOperand(rule.operator);
        const comparesToVariable = Boolean(rule.otherVariable);
        return (
          <div
            key={rule.id}
            className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/60 p-2"
          >
            <div className="flex items-center gap-1">
              <span className="text-[10px] font-bold uppercase tracking-wide text-zinc-500">
                Rule {index + 1}
              </span>
              <button
                type="button"
                onClick={() =>
                  setRules(rules.filter((_entry, i) => i !== index))
                }
                title="Remove rule"
                className="ml-auto rounded p-1 text-zinc-400 transition hover:bg-red-50 hover:text-red-600"
              >
                <IconTrash />
              </button>
            </div>

            <VariablePicker
              botId={picker.botId}
              value={rule.variable}
              onChange={(variable) => updateRule(index, { ...rule, variable })}
              flowVariables={picker.flowVariables}
              onCreateFlowVariable={picker.onCreateFlowVariable}
              onVariableCreated={picker.onVariableCreated}
            />

            <select
              value={rule.operator}
              onChange={(event) =>
                updateRule(index, {
                  ...rule,
                  operator: event.target.value as ConditionOperator,
                })
              }
              aria-label={`Rule ${index + 1} comparison`}
              className={`${inputClass} !py-1 text-[11px]`}
            >
              {CONDITION_OPERATORS.map((operator) => (
                <option key={operator} value={operator}>
                  {CONDITION_OPERATOR_LABELS[operator]}
                </option>
              ))}
            </select>

            {needsOperand ? (
              <div className="grid grid-cols-[92px_minmax(0,1fr)] items-center gap-1.5">
                <select
                  value={comparesToVariable ? "variable" : "value"}
                  onChange={(event) =>
                    updateRule(index, {
                      ...rule,
                      otherVariable:
                        event.target.value === "variable" ? "" : undefined,
                    })
                  }
                  aria-label={`Rule ${index + 1} value source`}
                  className={`${inputClass} !py-1 text-[11px]`}
                >
                  <option value="value">Value</option>
                  <option value="variable">Variable</option>
                </select>

                {comparesToVariable ? (
                  <VariablePicker
                    botId={picker.botId}
                    value={rule.otherVariable ?? ""}
                    onChange={(otherVariable) =>
                      updateRule(index, { ...rule, otherVariable })
                    }
                    flowVariables={picker.flowVariables}
                    onCreateFlowVariable={picker.onCreateFlowVariable}
                    onVariableCreated={picker.onVariableCreated}
                  />
                ) : (
                  <input
                    value={rule.value ?? ""}
                    onChange={(event) =>
                      updateRule(index, {
                        ...rule,
                        value: event.target.value,
                        otherVariable: undefined,
                      })
                    }
                    maxLength={500}
                    placeholder="Compare with…"
                    aria-label={`Rule ${index + 1} value`}
                    className={`${inputClass} !py-1 text-[11px]`}
                  />
                )}
              </div>
            ) : null}

            <label className="block">
              <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                When it matches, go to
              </span>
              <TargetSelect
                value={rule.next}
                steps={steps}
                flows={flows}
                currentFlowId={currentFlowId}
                currentKey={step.key}
                label={`Rule ${index + 1} target`}
                onChange={(next) => updateRule(index, { ...rule, next })}
              />
            </label>
          </div>
        );
      })}

      <button
        type="button"
        className={smallButtonClass}
        onClick={() =>
          setRules([
            ...rules,
            {
              id: newRuleId(),
              variable: "",
              operator: "equals",
              value: "",
              next: "",
            },
          ])
        }
        disabled={rules.length >= 20}
      >
        <IconPlus />
        Add rule
      </button>

      <label className="block">
        <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
          Otherwise go to
        </span>
        <TargetSelect
          value={branches.else ?? ""}
          steps={steps}
          flows={flows}
          currentFlowId={currentFlowId}
          currentKey={step.key}
          label="Otherwise target"
          onChange={(value) => updateBranches({ ...branches, else: value || null })}
        />
      </label>
    </div>
  );
}

function SetVariableNodeEditor({
  step,
  onChange,
  ...picker
}: Omit<Props, "flows" | "steps">) {
  const config = readSetVariableConfig(step.config);
  const parsed = setVariableNodeConfigSchema.safeParse(step.config);

  function setConfig(patch: Record<string, unknown>) {
    onChange({ ...step, config: { ...step.config, ...patch } });
  }

  return (
    <div className="space-y-3">
      <label className="block">
        <span className={labelClass}>Variable to set</span>
        <VariablePicker
          botId={picker.botId}
          value={config.variable}
          onChange={(variable) => setConfig({ variable })}
          flowVariables={picker.flowVariables}
          onCreateFlowVariable={picker.onCreateFlowVariable}
          onVariableCreated={picker.onVariableCreated}
        />
      </label>

      <label className="block">
        <span className={labelClass}>Value comes from</span>
        <select
          value={config.mode}
          onChange={(event) => setConfig({ mode: event.target.value })}
          aria-label="Value source"
          className={`${inputClass} !py-1.5 text-xs`}
        >
          <option value="value">Text or variables</option>
          <option value="variable">Another variable</option>
          <option value="formula">Numeric formula</option>
        </select>
      </label>

      {config.mode === "variable" ? (
        <VariablePicker
          botId={picker.botId}
          value={config.source}
          onChange={(source) => setConfig({ source })}
          flowVariables={picker.flowVariables}
          onCreateFlowVariable={picker.onCreateFlowVariable}
          onVariableCreated={picker.onVariableCreated}
        />
      ) : (
        <label className="block">
          <span className={labelClass}>
            {config.mode === "formula" ? "Formula" : "Value"}
          </span>
          <input
            value={config.value}
            onChange={(event) => setConfig({ value: event.target.value })}
            maxLength={2000}
            placeholder={
              config.mode === "formula"
                ? "({price} * 2) + 5"
                : "Hello {first_name}"
            }
            className={`${inputClass} !py-1.5 text-xs`}
          />
          <span className="mt-1 block text-[10px] text-zinc-500">
            {config.mode === "formula"
              ? "Supports + - * / % and parentheses, after variables are filled in."
              : "Variables look like {first_name}."}
          </span>
          <InsertVariable
            {...picker}
            onInsert={(key) =>
              setConfig({ value: appendVariable(config.value, key) })
            }
          />
        </label>
      )}

      {!parsed.success ? (
        <p className="text-[10px] text-red-600">
          {parsed.error.issues[0]?.message}
        </p>
      ) : null}
    </div>
  );
}

function newAiField(): AiNodeField {
  return {
    key: `field_${Math.random().toString(36).slice(2, 7)}`,
    name: "",
    description: "",
    variable: "",
    type: "text",
    choices: [],
  };
}

function AiNodeEditor({
  step,
  onChange,
  ...picker
}: Omit<Props, "flows" | "steps">) {
  const config = readAiNodeConfig(step.config);
  const parsed = aiNodeConfigSchema.safeParse(step.config);

  function setConfig(patch: Record<string, unknown>) {
    onChange({ ...step, config: { ...step.config, ...patch } });
  }

  function setFields(fields: AiNodeField[]) {
    setConfig({ fields });
  }

  return (
    <div className="space-y-3">
      <label className="block">
        <span className={labelClass}>What the AI should do</span>
        <textarea
          value={config.prompt}
          onChange={(event) => setConfig({ prompt: event.target.value })}
          rows={5}
          maxLength={4000}
          placeholder="Write a reply, summarize {notes}, classify the request…"
          className={`${inputClass} resize-y`}
        />
        <InsertVariable
          {...picker}
          onInsert={(key) =>
            setConfig({ prompt: appendVariable(config.prompt, key) })
          }
        />
      </label>

      <label className="block">
        <span className={labelClass}>Save as</span>
        <select
          value={config.mode}
          onChange={(event) => setConfig({ mode: event.target.value })}
          aria-label="AI output mode"
          className={`${inputClass} !py-1.5 text-xs`}
        >
          <option value="text">One text variable</option>
          <option value="fields">Structured fields</option>
        </select>
      </label>

      <label className="flex items-start gap-2 rounded-lg border border-zinc-200 bg-zinc-50/60 px-2.5 py-2">
        <input
          type="checkbox"
          checked={config.includeHistory}
          onChange={(event) =>
            setConfig({ includeHistory: event.target.checked })
          }
          className="mt-0.5 h-3.5 w-3.5 rounded border-zinc-300 text-brand-600"
        />
        <span className="text-[11px] leading-4 text-zinc-600">
          Include recent conversation
          <span className="block text-[10px] text-zinc-400">
            Adds the last 20 chat messages to the prompt.
          </span>
        </span>
      </label>

      {config.mode === "text" ? (
        <label className="block">
          <span className={labelClass}>Output variable</span>
          <VariablePicker
            botId={picker.botId}
            value={config.variable}
            onChange={(variable) => setConfig({ variable })}
            flowVariables={picker.flowVariables}
            onCreateFlowVariable={picker.onCreateFlowVariable}
            onVariableCreated={picker.onVariableCreated}
          />
        </label>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className={labelClass}>Fields</span>
            <button
              type="button"
              className={smallButtonClass}
              onClick={() => setFields([...config.fields, newAiField()])}
              disabled={config.fields.length >= 20}
            >
              <IconPlus />
              Add field
            </button>
          </div>

          {config.fields.map((field, index) => (
            <div
              key={index}
              className="space-y-1.5 rounded-xl border border-zinc-200 bg-zinc-50/60 p-2"
            >
              <div className="flex items-center gap-1">
                <span className="font-mono text-[10px] text-zinc-500">
                  {field.key}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    setFields(
                      config.fields.filter((_entry, i) => i !== index),
                    )
                  }
                  title="Remove field"
                  className="ml-auto rounded p-1 text-zinc-400 transition hover:bg-red-50 hover:text-red-600"
                >
                  <IconTrash />
                </button>
              </div>
              <input
                value={field.name}
                onChange={(event) =>
                  setFields(
                    config.fields.map((entry, i) =>
                      i === index
                        ? { ...entry, name: event.target.value }
                        : entry,
                    ),
                  )
                }
                maxLength={80}
                placeholder="Field name"
                className={`${inputClass} !py-1.5 text-xs`}
              />
              <input
                value={field.description}
                onChange={(event) =>
                  setFields(
                    config.fields.map((entry, i) =>
                      i === index
                        ? { ...entry, description: event.target.value }
                        : entry,
                    ),
                  )
                }
                maxLength={300}
                placeholder="What the AI should put here"
                className={`${inputClass} !py-1.5 text-[11px]`}
              />
              <div className="grid grid-cols-[92px_minmax(0,1fr)] items-center gap-1.5">
                <select
                  value={field.type}
                  onChange={(event) =>
                    setFields(
                      config.fields.map((entry, i) =>
                        i === index
                          ? {
                              ...entry,
                              type: event.target.value as AiNodeField["type"],
                              ...(event.target.value !== "choice"
                                ? { choices: [] }
                                : {}),
                            }
                          : entry,
                      ),
                    )
                  }
                  aria-label={`Field ${index + 1} type`}
                  className={`${inputClass} !py-1 text-[10px]`}
                >
                  {AI_FIELD_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {AI_FIELD_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
                {field.type === "choice" ? (
                  <span className="text-[10px] text-zinc-400">
                    Pick one of the values below
                  </span>
                ) : (
                  <span className="text-[10px] text-zinc-400">
                    {field.type === "yes_no"
                      ? "Saved as yes / no"
                      : field.type === "number"
                        ? "Saved as a number"
                        : "Saved as text"}
                  </span>
                )}
              </div>

              {field.type === "choice" ? (
                <div className="space-y-1">
                  {field.choices.map((choice, choiceIndex) => (
                    <div
                      key={choiceIndex}
                      className="flex items-center gap-1"
                    >
                      <input
                        value={choice}
                        onChange={(event) =>
                          setFields(
                            config.fields.map((entry, i) =>
                              i === index
                                ? {
                                    ...entry,
                                    choices: entry.choices.map((value, j) =>
                                      j === choiceIndex
                                        ? event.target.value
                                        : value,
                                    ),
                                  }
                                : entry,
                            ),
                          )
                        }
                        maxLength={80}
                        placeholder="Allowed value"
                        className={`${inputClass} !py-1 text-[10px]`}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setFields(
                            config.fields.map((entry, i) =>
                              i === index
                                ? {
                                    ...entry,
                                    choices: entry.choices.filter(
                                      (_value, j) => j !== choiceIndex,
                                    ),
                                  }
                                : entry,
                            ),
                          )
                        }
                        title="Remove value"
                        className="rounded p-1 text-zinc-400 transition hover:bg-red-50 hover:text-red-600"
                      >
                        <IconTrash />
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() =>
                      setFields(
                        config.fields.map((entry, i) =>
                          i === index
                            ? {
                                ...entry,
                                choices:
                                  entry.choices.length >= 20
                                    ? entry.choices
                                    : [...entry.choices, ""],
                              }
                            : entry,
                        ),
                      )
                    }
                    className="text-[10px] font-semibold text-brand-700"
                  >
                    + Add allowed value
                  </button>
                </div>
              ) : null}
              <VariablePicker
                botId={picker.botId}
                value={field.variable}
                onChange={(variable) =>
                  setFields(
                    config.fields.map((entry, i) =>
                      i === index ? { ...entry, variable } : entry,
                    ),
                  )
                }
                flowVariables={picker.flowVariables}
                onCreateFlowVariable={picker.onCreateFlowVariable}
                onVariableCreated={picker.onVariableCreated}
              />
            </div>
          ))}

          {config.fields.length === 0 ? (
            <p className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-2 py-2 text-center text-[10px] text-zinc-500">
              Add the fields the AI should return.
            </p>
          ) : null}
        </div>
      )}

      {!parsed.success ? (
        <p className="text-[10px] text-red-600">
          {parsed.error.issues[0]?.message}
        </p>
      ) : null}

      <p className="rounded-lg border border-violet-200 bg-violet-50 px-2.5 py-2 text-[10px] leading-4 text-violet-800">
        Each AI node counts as one AI call on the free plan. At the free limit
        or when the call fails, the Error output is followed. Connect Success
        and Error on the canvas.
      </p>
    </div>
  );
}

function newHeader(): ApiHeader {
  return { key: "", value: "" };
}

function newMapping(): ApiMapping {
  return { source: "", variable: "" };
}

type ApiTestResult = {
  ok: boolean;
  status?: number;
  statusText?: string;
  durationMs?: number;
  contentType?: string | null;
  text?: string;
  json?: unknown;
  error?: string;
  finalUrl?: string;
  sampleValues?: Record<string, string>;
};

type FieldNode = {
  path: string;
  label: string;
  depth: number;
  leaf: boolean;
  preview?: string;
};

const LEAF_LIMIT = 400;

function previewValue(value: unknown): string {
  if (value === null) return "null";
  if (value === undefined) return "";
  if (typeof value === "string") {
    return value.length > 80 ? `${value.slice(0, 79)}…` : value;
  }
  return String(value);
}

function buildFieldTree(
  value: unknown,
  path = "",
  label = "response",
  depth = 0,
  output: FieldNode[] = [],
): FieldNode[] {
  if (output.length >= LEAF_LIMIT) return output;

  if (Array.isArray(value)) {
    output.push({
      path,
      label: `${label} [${value.length}]`,
      depth,
      leaf: false,
    });
    value.forEach((entry, index) => {
      const childPath = path ? `${path}.${index}` : String(index);
      buildFieldTree(entry, childPath, `[${index}]`, depth + 1, output);
    });
    return output;
  }

  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>);
    if (path) {
      output.push({
        path,
        label: `${label} {${entries.length}}`,
        depth,
        leaf: false,
      });
      depth += 1;
    }
    for (const [key, entry] of entries) {
      const childPath = path ? `${path}.${key}` : key;
      buildFieldTree(entry, childPath, key, depth, output);
    }
    return output;
  }

  output.push({
    path,
    label,
    depth,
    leaf: true,
    preview: previewValue(value),
  });
  return output;
}

function truncateTree(rows: FieldNode[]): FieldNode[] {
  return rows.slice(0, LEAF_LIMIT);
}

function ApiRequestNodeEditor({
  step,
  onChange,
  ...picker
}: Omit<Props, "flows" | "steps">) {
  const config = readApiRequestConfig(step.config);

  function setConfig(patch: Record<string, unknown>) {
    onChange({ ...step, config: { ...step.config, ...patch } });
    if (
      "url" in patch ||
      "method" in patch ||
      "headers" in patch ||
      "body" in patch ||
      "bodyType" in patch ||
      "timeoutSeconds" in patch
    ) {
      setTestResult(null);
      setSelectedPath(null);
    }
  }

  function setHeaders(headers: ApiHeader[]) {
    setConfig({ headers });
  }

  function setMappings(mappings: ApiMapping[]) {
    setConfig({ mappings });
  }

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ApiTestResult | null>(null);
  const [selectedPath, setSelectedPath] = useState<string | null>(null);

  async function runTest() {
    if (!config.url.trim() || testing) return;
    setTesting(true);
    setTestResult(null);
    setSelectedPath(null);
    try {
      const response = await fetch(`/api/chatbots/${picker.botId}/api-test`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(config),
      });
      const data = (await response.json().catch(() => ({}))) as ApiTestResult;
      if (!response.ok && !data.error) {
        throw new Error("The test request failed.");
      }
      setTestResult(data);
    } catch (error) {
      setTestResult({
        ok: false,
        error:
          error instanceof Error ? error.message : "The test request failed.",
      });
    } finally {
      setTesting(false);
    }
  }

  function chooseField(path: string) {
    if (!config.mappings.some((mapping) => mapping.source === path)) {
      setMappings([...config.mappings, { source: path, variable: "" }]);
    }
    setSelectedPath(path);
  }

  function mappingFor(path: string): ApiMapping | undefined {
    return config.mappings.find((mapping) => mapping.source === path);
  }

  function setMappingVariable(path: string, variable: string) {
    setMappings(
      config.mappings.map((mapping) =>
        mapping.source === path ? { ...mapping, variable } : mapping,
      ),
    );
  }

  function removeMapping(path: string) {
    setMappings(
      config.mappings.filter((mapping) => mapping.source !== path),
    );
    if (selectedPath === path) setSelectedPath(null);
  }

  const tree =
    testResult?.json !== null && testResult?.json !== undefined
      ? truncateTree(buildFieldTree(testResult.json))
      : [];
  const selectedMapping = selectedPath ? mappingFor(selectedPath) : undefined;

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[92px_minmax(0,1fr)] items-center gap-1.5">
        <select
          value={config.method}
          onChange={(event) => setConfig({ method: event.target.value })}
          aria-label="HTTP method"
          className={`${inputClass} !py-1.5 text-[11px]`}
        >
          {API_METHODS.map((method) => (
            <option key={method} value={method}>
              {method}
            </option>
          ))}
        </select>
        <input
          value={config.url}
          onChange={(event) => setConfig({ url: event.target.value })}
          maxLength={2000}
          placeholder="https://api.example.com/orders/{order_id}"
          aria-label="API URL"
          className={`${inputClass} !py-1.5 text-[11px]`}
        />
      </div>

      <label className="block">
        <span className={labelClass}>Timeout (seconds)</span>
        <input
          type="number"
          min={1}
          max={20}
          value={config.timeoutSeconds}
          onChange={(event) =>
            setConfig({ timeoutSeconds: Number(event.target.value) || 10 })
          }
          className={`${inputClass} !w-24 !py-1.5 text-xs`}
        />
      </label>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className={labelClass}>Headers</span>
          <button
            type="button"
            className={smallButtonClass}
            onClick={() => setHeaders([...config.headers, newHeader()])}
            disabled={config.headers.length >= 20}
          >
            <IconPlus />
            Add
          </button>
        </div>
        {config.headers.map((header, index) => (
          <div
            key={index}
            className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_24px] items-center gap-1"
          >
            <input
              value={header.key}
              onChange={(event) =>
                setHeaders(
                  config.headers.map((entry, i) =>
                    i === index ? { ...entry, key: event.target.value } : entry,
                  ),
                )
              }
              maxLength={100}
              placeholder="Header"
              className={`${inputClass} !py-1 text-[10px]`}
            />
            <input
              value={header.value}
              onChange={(event) =>
                setHeaders(
                  config.headers.map((entry, i) =>
                    i === index
                      ? { ...entry, value: event.target.value }
                      : entry,
                  ),
                )
              }
              maxLength={2000}
              placeholder="Value"
              className={`${inputClass} !py-1 text-[10px]`}
            />
            <button
              type="button"
              onClick={() =>
                setHeaders(config.headers.filter((_entry, i) => i !== index))
              }
              title="Remove header"
              className="rounded p-1 text-zinc-400 transition hover:bg-red-50 hover:text-red-600"
            >
              <IconTrash />
            </button>
          </div>
        ))}
      </div>

      <label className="block">
        <span className={labelClass}>Body</span>
        <select
          value={config.bodyType}
          onChange={(event) => setConfig({ bodyType: event.target.value })}
          aria-label="Body type"
          className={`${inputClass} !py-1.5 text-xs`}
        >
          <option value="none">No body</option>
          <option value="json">JSON</option>
          <option value="text">Text</option>
        </select>
      </label>

      {config.bodyType !== "none" ? (
        <textarea
          value={config.body}
          onChange={(event) => setConfig({ body: event.target.value })}
          rows={4}
          maxLength={20000}
          placeholder={
            config.bodyType === "json"
              ? '{"email": "{email}"}'
              : "Text body"
          }
          className={`${inputClass} resize-y font-mono text-[11px]`}
        />
      ) : null}

      <label className="block">
        <span className={labelClass}>Save raw response to (optional)</span>
        <VariablePicker
          botId={picker.botId}
          value={config.responseVariable}
          onChange={(responseVariable) => setConfig({ responseVariable })}
          flowVariables={picker.flowVariables}
          onCreateFlowVariable={picker.onCreateFlowVariable}
          onVariableCreated={picker.onVariableCreated}
        />
      </label>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className={labelClass}>Test &amp; map response</span>
          <button
            type="button"
            className={smallButtonClass}
            onClick={() => void runTest()}
            disabled={testing || !config.url.trim()}
          >
            <IconRefresh />
            {testing ? "Testing…" : "Test"}
          </button>
        </div>

        {testResult?.error ? (
          <p className="rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[10px] text-red-700">
            {testResult.error}
          </p>
        ) : null}

        {testResult && !testResult.error ? (
          <div className="space-y-1.5 rounded-lg border border-zinc-200 bg-white p-2">
            <p className="text-[10px] text-zinc-500">
              HTTP {testResult.status} {testResult.statusText}
              {testResult.durationMs !== undefined
                ? ` · ${testResult.durationMs} ms`
                : ""}
            </p>

            {tree.length > 0 ? (
              <div className="max-h-64 overflow-auto rounded-md border border-zinc-100 bg-zinc-50/60 p-1">
                {tree.map((node, index) =>
                  node.leaf ? (
                    <div key={`${node.path}-${index}`}>
                      <button
                        type="button"
                        onClick={() => chooseField(node.path)}
                        style={{ paddingLeft: 6 + node.depth * 12 }}
                        className={`flex w-full items-center gap-1.5 rounded px-1 py-0.5 text-left text-[10px] transition ${
                          selectedPath === node.path
                            ? "bg-brand-50 text-brand-800"
                            : "text-zinc-700 hover:bg-white"
                        }`}
                      >
                        <span className="font-mono font-semibold">
                          {node.label}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-zinc-400">
                          {node.preview}
                        </span>
                        {mappingFor(node.path)?.variable ? (
                          <span className="shrink-0 rounded bg-emerald-100 px-1 text-[9px] font-semibold text-emerald-700">
                            {`{${mappingFor(node.path)?.variable}}`}
                          </span>
                        ) : (
                          <span className="shrink-0 text-[9px] text-brand-600">
                            Map
                          </span>
                        )}
                      </button>

                      {selectedPath === node.path && selectedMapping ? (
                        <div
                          className="space-y-1 py-1 pr-1"
                          style={{ paddingLeft: 12 + node.depth * 12 }}
                        >
                          <VariablePicker
                            botId={picker.botId}
                            value={selectedMapping.variable}
                            onChange={(variable) =>
                              setMappingVariable(node.path, variable)
                            }
                            flowVariables={picker.flowVariables}
                            onCreateFlowVariable={picker.onCreateFlowVariable}
                            onVariableCreated={picker.onVariableCreated}
                          />
                          <button
                            type="button"
                            onClick={() => removeMapping(node.path)}
                            className="text-[10px] font-semibold text-red-600"
                          >
                            Remove mapping
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : (
                    <p
                      key={`${node.path}-${index}`}
                      style={{ paddingLeft: 6 + node.depth * 12 }}
                      className="py-0.5 font-mono text-[10px] font-semibold text-zinc-500"
                    >
                      {node.label}
                    </p>
                  ),
                )}
                {buildFieldTree(testResult.json).length > LEAF_LIMIT ? (
                  <p className="px-1 py-1 text-[10px] text-amber-700">
                    The response is larger; only the first {LEAF_LIMIT} rows
                    are shown. Use a manual dot-path below for the rest.
                  </p>
                ) : null}
              </div>
            ) : testResult.json !== null && testResult.json !== undefined ? (
              <p className="text-[10px] text-zinc-500">
                The response has no fields to map. Use the raw response variable
                or a dot-path below.
              </p>
            ) : (
              <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-zinc-50 p-1.5 text-[10px] text-zinc-600">
                {testResult.text || "(empty response)"}
              </pre>
            )}

            {testResult.sampleValues &&
            Object.keys(testResult.sampleValues).length > 0 ? (
              <p className="text-[9px] leading-3 text-zinc-400">
                Sample values:{" "}
                {Object.entries(testResult.sampleValues)
                  .map(([key, value]) => `${key}=${value}`)
                  .join(", ")}
              </p>
            ) : null}
          </div>
        ) : !testResult?.error ? (
          <p className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-2 py-2 text-[10px] leading-4 text-zinc-500">
            Test the request first to pick response fields. You can still map
            fields with manual dot-paths below.
          </p>
        ) : null}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <span className={labelClass}>Mapped fields (dot-path fallback)</span>
          <button
            type="button"
            className={smallButtonClass}
            onClick={() => setMappings([...config.mappings, newMapping()])}
            disabled={config.mappings.length >= 20}
          >
            <IconPlus />
            Add
          </button>
        </div>
        {config.mappings.map((mapping, index) => (
          <div
            key={index}
            className="space-y-1 rounded-lg border border-zinc-200 bg-zinc-50/60 p-1.5"
          >
            <div className="flex items-center gap-1">
              <input
                value={mapping.source}
                onChange={(event) =>
                  setMappings(
                    config.mappings.map((entry, i) =>
                      i === index
                        ? { ...entry, source: event.target.value }
                        : entry,
                    ),
                  )
                }
                maxLength={200}
                placeholder="data.order.id (empty = whole body)"
                className={`${inputClass} !py-1 text-[10px]`}
              />
              <button
                type="button"
                onClick={() =>
                  removeMapping(mapping.source)
                }
                title="Remove mapping"
                className="rounded p-1 text-zinc-400 transition hover:bg-red-50 hover:text-red-600"
              >
                <IconTrash />
              </button>
            </div>
            <VariablePicker
              botId={picker.botId}
              value={mapping.variable}
              onChange={(variable) =>
                setMappings(
                  config.mappings.map((entry, i) =>
                    i === index ? { ...entry, variable } : entry,
                  ),
                )
              }
              flowVariables={picker.flowVariables}
              onCreateFlowVariable={picker.onCreateFlowVariable}
              onVariableCreated={picker.onVariableCreated}
            />
          </div>
        ))}
      </div>

      <p className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-2 text-[10px] leading-4 text-sky-800">
        Connect the Success and Error outputs. Private/internal addresses are
        blocked. Variables like {"{order_id}"} work in the URL, headers and
        body.
      </p>
    </div>
  );
}

export function LogicNodeEditor(props: Props) {
  const { step, steps, onChange } = props;
  const picker: PickerProps = {
    botId: props.botId,
    flowVariables: props.flowVariables,
    onCreateFlowVariable: props.onCreateFlowVariable,
    onVariableCreated: props.onVariableCreated,
  };

  if (step.type === "condition") {
    return (
      <ConditionNodeEditor
        step={step}
        steps={steps}
        flows={props.flows}
        currentFlowId={props.currentFlowId}
        onChange={onChange}
        {...picker}
      />
    );
  }
  if (step.type === "set_variable") {
    return (
      <SetVariableNodeEditor step={step} onChange={onChange} {...picker} />
    );
  }
  if (step.type === "ai") {
    return <AiNodeEditor step={step} onChange={onChange} {...picker} />;
  }
  if (step.type === "api_request") {
    return (
      <ApiRequestNodeEditor step={step} onChange={onChange} {...picker} />
    );
  }
  return null;
}
