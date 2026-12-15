"use client";

import { VariablePicker } from "@/components/flows/variable-picker";
import { inputClass } from "@/components/flows/ui";
import { IconTrash } from "@/components/ui/icons";
import { CONTACT_FIELDS } from "@/lib/flows/variables";
import type {
  FlowButton,
  FlowClickSave,
  FlowOption,
} from "@/lib/flows/types";

export type VariableCreated = {
  kind: "custom_attribute" | "bot_variable";
  key: string;
  name: string;
};

export type PickerProps = {
  botId: string;
  flowVariables: Array<{ key: string; label?: string }>;
  onCreateFlowVariable?: (name: string) => string | null;
  onVariableCreated?: (created: VariableCreated) => void;
};

function SaveEditor({
  botId,
  save,
  flowVariables,
  onCreateFlowVariable,
  onVariableCreated,
  onChange,
}: PickerProps & {
  save: FlowClickSave;
  onChange: (save: FlowClickSave | undefined) => void;
}) {
  const isVariable = save.target === "variable";

  return (
    <div className="space-y-1.5 rounded-lg bg-white p-2 ring-1 ring-zinc-200">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
          On click, save
        </span>
        <button
          type="button"
          className="text-[10px] font-semibold text-red-600"
          onClick={() => onChange(undefined)}
        >
          Remove
        </button>
      </div>

      <div className="grid grid-cols-[100px_minmax(0,1fr)] items-center gap-1.5">
        <select
          value={save.target}
          onChange={(event) =>
            onChange(
              event.target.value === "contact_field"
                ? {
                    target: "contact_field",
                    field: "first_name",
                    value: save.value,
                  }
                : { target: "variable", variable: "", value: save.value },
            )
          }
          aria-label="Save target"
          className={`${inputClass} !py-1 text-[11px]`}
        >
          <option value="variable">Variable</option>
          <option value="contact_field">Contact field</option>
        </select>

        {isVariable ? (
          <VariablePicker
            botId={botId}
            value={save.variable}
            onChange={(variable) =>
              onChange({ target: "variable", variable, value: save.value })
            }
            flowVariables={flowVariables}
            onCreateFlowVariable={onCreateFlowVariable}
            onVariableCreated={onVariableCreated}
          />
        ) : (
          <select
            value={save.field}
            onChange={(event) =>
              onChange({
                target: "contact_field",
                field: event.target.value,
                value: save.value,
              })
            }
            aria-label="Contact field"
            className={`${inputClass} !py-1 text-[11px]`}
          >
            {CONTACT_FIELDS.map((field) => (
              <option key={field.key} value={field.key}>
                {field.label}
              </option>
            ))}
          </select>
        )}
      </div>

      <input
        value={save.value}
        onChange={(event) =>
          onChange({ ...save, value: event.target.value })
        }
        maxLength={500}
        placeholder="Value, e.g. Pro"
        aria-label="Value to save"
        className={`${inputClass} !py-1 text-[11px]`}
      />
    </div>
  );
}

export function ButtonRow({
  botId,
  button,
  index,
  flows,
  flowVariables,
  onCreateFlowVariable,
  onVariableCreated,
  onChange,
  onRemove,
}: PickerProps & {
  button: FlowButton;
  index: number;
  flows: FlowOption[];
  onChange: (button: FlowButton) => void;
  onRemove: () => void;
}) {
  return (
    <li className="space-y-1.5 rounded-xl border border-zinc-200 bg-zinc-50/70 p-2">
      <div className="flex items-center gap-1">
        <span className="text-[10px] font-bold uppercase tracking-wide text-zinc-500">
          {index === 0 ? "Button" : `Button ${index + 1}`}
        </span>
        <button
          type="button"
          onClick={onRemove}
          title="Remove button"
          className="ml-auto rounded p-1 text-zinc-400 transition hover:bg-red-50 hover:text-red-600"
        >
          <IconTrash />
        </button>
      </div>

      <input
        value={button.label}
        onChange={(event) => onChange({ ...button, label: event.target.value })}
        maxLength={80}
        placeholder="Button label"
        aria-label="Button label"
        className={`${inputClass} !py-1.5 text-xs`}
      />

      <div className="grid grid-cols-[92px_minmax(0,1fr)] items-center gap-1.5">
        <select
          value={button.action.type}
          onChange={(event) =>
            onChange({
              ...button,
              action:
                event.target.value === "flow"
                  ? { type: "flow", flowId: flows[0]?.id ?? "" }
                  : { type: "url", url: "" },
            })
          }
          aria-label="Button action"
          className={`${inputClass} !py-1 text-[11px]`}
        >
          <option value="url">Open URL</option>
          <option value="flow">Run flow</option>
        </select>

        {button.action.type === "url" ? (
          <input
            value={button.action.url}
            onChange={(event) =>
              onChange({
                ...button,
                action: { type: "url", url: event.target.value },
              })
            }
            maxLength={2000}
            placeholder="https://example.com"
            aria-label="Button URL"
            className={`${inputClass} !py-1 text-[11px]`}
          />
        ) : (
          <select
            value={button.action.flowId}
            onChange={(event) =>
              onChange({
                ...button,
                action: { type: "flow", flowId: event.target.value },
              })
            }
            aria-label="Flow to run"
            className={`${inputClass} !py-1 text-[11px]`}
          >
            <option value="">Choose a flow…</option>
            {flows.map((flow) => (
              <option key={flow.id} value={flow.id}>
                {flow.name}
                {flow.active ? "" : " (inactive)"}
              </option>
            ))}
          </select>
        )}
      </div>

      {button.save ? (
        <SaveEditor
          botId={botId}
          save={button.save}
          flowVariables={flowVariables}
          onCreateFlowVariable={onCreateFlowVariable}
          onVariableCreated={onVariableCreated}
          onChange={(save) => onChange({ ...button, save })}
        />
      ) : (
        <button
          type="button"
          className="text-[10px] font-semibold text-brand-700"
          onClick={() =>
            onChange({
              ...button,
              save: { target: "variable", variable: "", value: "" },
            })
          }
        >
          + Save a value on click
        </button>
      )}
    </li>
  );
}
