"use client";

import { useEffect, useState } from "react";

import { IconPlus } from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import {
  inputClass,
  labelClass,
  primaryButtonClass,
  smallButtonClass,
} from "@/components/flows/ui";
import {
  FLOW_PARAMETER_TYPE_LABELS,
  FLOW_PARAMETER_TYPES,
  type FlowParameterType,
} from "@/lib/flows/types";
import {
  VARIABLE_GROUP_LABELS,
  VARIABLE_NAME_PATTERN,
  buildVariableCatalog,
  variableKeyFromName,
  type VariableGroup,
  type VariableOption,
} from "@/lib/flows/variables";

type AttributeRow = {
  id: string;
  name: string;
  key: string;
  type: string;
};

type BotVariableRow = {
  id: string;
  name: string;
  key: string;
  value: string;
};

type CreationKind = "bot_variable" | "custom_attribute" | "flow_variable";

type Props = {
  botId: string;
  value: string;
  onChange: (key: string) => void;
  /** Flow variables declared in the current flow (builder state). */
  flowVariables?: ReadonlyArray<{ key: string; label?: string }>;
  /** Creates a flow variable; returns its key, or null when rejected. */
  onCreateFlowVariable?: (
    name: string,
  ) => Promise<string | null> | string | null;
  /** Told when the + dialog created a bot variable or custom attribute. */
  onVariableCreated?: (created: {
    kind: "custom_attribute" | "bot_variable";
    key: string;
    name: string;
  }) => void;
  /** Hide the + button (read-only pickers). */
  allowCreate?: boolean;
  /** Restrict the groups shown in the select (defaults to every group). */
  allowedGroups?: ReadonlyArray<VariableGroup>;
  disabled?: boolean;
  className?: string;
};

const GROUP_ORDER: VariableGroup[] = [
  "contact_field",
  "custom_attribute",
  "bot_variable",
  "flow_variable",
  "system",
];

function optionLabel(option: VariableOption): string {
  return option.label && option.label !== option.key
    ? `${option.key} · ${option.label}`
    : option.key;
}

/**
 * Grouped variable picker used by every builder field. The + button creates a
 * bot variable, a custom attribute, or a flow variable on the spot.
 */
export function VariablePicker({
  botId,
  value,
  onChange,
  flowVariables = [],
  onCreateFlowVariable,
  onVariableCreated,
  allowCreate = true,
  allowedGroups,
  disabled = false,
  className = "",
}: Props) {
  const [attributes, setAttributes] = useState<AttributeRow[]>([]);
  const [botVariables, setBotVariables] = useState<BotVariableRow[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [creating, setCreating] = useState<CreationKind | null>(null);
  const [name, setName] = useState("");
  const [attributeType, setAttributeType] = useState<FlowParameterType>("text");
  const [variableValue, setVariableValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    fetch(`/api/chatbots/${botId}/variables`, { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as {
          attributes?: AttributeRow[];
          botVariables?: BotVariableRow[];
        };
        if (!response.ok || cancelled) return;
        setAttributes(data.attributes ?? []);
        setBotVariables(data.botVariables ?? []);
      })
      .catch(() => {
        /* The picker still works with contact and system variables. */
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, [botId]);

  const catalog = buildVariableCatalog({
    attributes,
    botVariables,
    flowVariables,
  });

  const visibleGroups = allowedGroups
    ? GROUP_ORDER.filter((group) => allowedGroups.includes(group))
    : GROUP_ORDER;
  const groups = visibleGroups
    .map((group) => ({
      group,
      options: catalog.filter((option) => option.group === group),
    }))
    .filter((entry) => entry.options.length > 0);

  const known = catalog.some((option) => option.key === value);

  function openCreate(kind: CreationKind) {
    setCreating(kind);
    setName("");
    setAttributeType("text");
    setVariableValue("");
    setError(null);
  }

  function closeCreate() {
    setCreating(null);
    setError(null);
  }

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || !creating || busy) return;

    setBusy(true);
    setError(null);

    try {
      if (creating === "flow_variable") {
        if (!VARIABLE_NAME_PATTERN.test(trimmed)) {
          setError(
            "Use letters, digits and underscores, starting with a letter or underscore.",
          );
          return;
        }
        if (!onCreateFlowVariable) {
          setError("Flow variables cannot be created here.");
          return;
        }

        const key = await onCreateFlowVariable(trimmed);
        if (!key) {
          setError(
            `“${trimmed}” is already used by another variable. Choose another name.`,
          );
          return;
        }
        onChange(key);
        closeCreate();
        return;
      }

      if (creating === "custom_attribute") {
        const response = await fetch(`/api/chatbots/${botId}/attributes`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: trimmed, type: attributeType }),
        });
        const data = (await response.json().catch(() => ({}))) as {
          attribute?: AttributeRow;
          error?: string;
        };
        if (!response.ok || !data.attribute) {
          setError(data.error || "Could not create the variable.");
          return;
        }

        setAttributes((current) => [...current, data.attribute!]);
        onVariableCreated?.({
          kind: "custom_attribute",
          key: data.attribute.key,
          name: data.attribute.name,
        });
        onChange(data.attribute.key);
        closeCreate();
        return;
      }

      const response = await fetch(`/api/chatbots/${botId}/bot-variables`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: trimmed, value: variableValue }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        variable?: BotVariableRow;
        error?: string;
      };
      if (!response.ok || !data.variable) {
        setError(data.error || "Could not create the variable.");
        return;
      }

      setBotVariables((current) => [...current, data.variable!]);
      onVariableCreated?.({
        kind: "bot_variable",
        key: data.variable.key,
        name: data.variable.name,
      });
      onChange(data.variable.key);
      closeCreate();
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const keyPreview = variableKeyFromName(name);

  return (
    <div className={`flex items-center gap-1.5 ${className}`}>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        className={inputClass}
      >
        <option value="">
          {loaded ? "Choose a variable…" : "Loading variables…"}
        </option>
        {value && !known ? <option value={value}>{value} (not declared)</option> : null}
        {groups.map(({ group, options }) => (
          <optgroup key={group} label={VARIABLE_GROUP_LABELS[group]}>
            {options.map((option) => (
              <option key={`${group}:${option.key}`} value={option.key}>
                {optionLabel(option)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      {allowCreate ? (
        <button
          type="button"
          onClick={() => openCreate("bot_variable")}
          disabled={disabled}
          title="Create a variable"
          className={`${smallButtonClass} h-[38px] w-[38px] shrink-0 justify-center px-0`}
        >
          <IconPlus />
        </button>
      ) : null}

      {creating ? (
        <Modal
          onClose={closeCreate}
          labelledBy="create-variable-title"
          widthClass="max-w-md"
        >
          <form onSubmit={create} className="p-5">
            <h4
              id="create-variable-title"
              className="text-sm font-semibold text-zinc-900"
            >
              Create a variable
            </h4>
            <p className="mt-1 text-xs text-zinc-500">
              Names are unique for this chatbot across every variable type.
            </p>

            <div className="mt-4">
              <span className={labelClass}>Type</span>
              <div className="flex flex-wrap gap-1 rounded-lg bg-zinc-100 p-1">
                {(
                  [
                    { kind: "bot_variable", label: "Bot variable" },
                    { kind: "custom_attribute", label: "Custom attribute" },
                    ...(onCreateFlowVariable
                      ? [{ kind: "flow_variable", label: "Flow variable" }]
                      : []),
                  ] as { kind: CreationKind; label: string }[]
                ).map((entry) => (
                  <button
                    key={entry.kind}
                    type="button"
                    onClick={() => {
                      setCreating(entry.kind);
                      setError(null);
                    }}
                    className={`flex-1 rounded-md px-2 py-1.5 text-[11px] font-semibold transition ${
                      creating === entry.kind
                        ? "bg-white text-zinc-900 shadow-sm"
                        : "text-zinc-500 hover:text-zinc-700"
                    }`}
                  >
                    {entry.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 space-y-3">
              <label className="block">
                <span className={labelClass}>Name</span>
                <input
                  autoFocus
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  maxLength={creating === "flow_variable" ? 40 : 60}
                  placeholder={
                    creating === "flow_variable" ? "order_status" : "Company"
                  }
                  className={inputClass}
                />
                {name.trim() ? (
                  <span className="mt-1 block text-[10px] text-zinc-400">
                    Variable: {"{"}
                    {creating === "flow_variable" ? name.trim() : keyPreview}
                    {"}"}
                  </span>
                ) : null}
              </label>

              {creating === "custom_attribute" ? (
                <label className="block">
                  <span className={labelClass}>Type</span>
                  <select
                    value={attributeType}
                    onChange={(event) =>
                      setAttributeType(event.target.value as FlowParameterType)
                    }
                    className={inputClass}
                  >
                    {FLOW_PARAMETER_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {FLOW_PARAMETER_TYPE_LABELS[type]}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}

              {creating === "bot_variable" ? (
                <label className="block">
                  <span className={labelClass}>Value</span>
                  <input
                    value={variableValue}
                    onChange={(event) => setVariableValue(event.target.value)}
                    maxLength={2000}
                    placeholder="support@example.com"
                    className={inputClass}
                  />
                </label>
              ) : null}
            </div>

            {error ? (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {error}
              </p>
            ) : null}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className={smallButtonClass}
                onClick={closeCreate}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={primaryButtonClass}
                disabled={busy || !name.trim()}
              >
                {busy ? "Creating…" : "Create"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}
    </div>
  );
}
