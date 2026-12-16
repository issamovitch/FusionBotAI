"use client";

import {
  ButtonRow,
  type PickerProps,
  type VariableCreated,
} from "@/components/flows/button-editor";
import { ActionNodeEditor } from "@/components/flows/action-node-editor";
import { ContentNodeEditor } from "@/components/flows/content-node-editor";
import { LogicNodeEditor } from "@/components/flows/logic-node-editor";
import { InsertVariable, appendVariable } from "@/components/flows/variable-insert";
import {
  inputClass,
  labelClass,
  smallButtonClass,
} from "@/components/flows/ui";
import { IconPlus } from "@/components/ui/icons";
import {
  readButtonsConfig,
  readQuickRepliesConfig,
  readTextConfig,
} from "@/lib/flows/node-config";
import type {
  FlowButton,
  FlowOption,
  FlowStepSnapshot,
} from "@/lib/flows/types";

type Props = PickerProps & {
  step: FlowStepSnapshot;
  steps: FlowStepSnapshot[];
  flows: FlowOption[];
  currentFlowId?: string;
  onChange: (step: FlowStepSnapshot) => void;
};

export type { VariableCreated };

export function NodeConfigEditor({
  botId,
  step,
  steps,
  flows,
  currentFlowId,
  flowVariables,
  onCreateFlowVariable,
  onVariableCreated,
  onChange,
}: Props) {
  const baseProps = {
    botId,
    flowVariables,
    onCreateFlowVariable,
    onVariableCreated,
  };

  if (step.type === "text") {
    const config = readTextConfig(step.config);
    return (
      <div className="space-y-3">
        <label className="block">
          <span className={labelClass}>Message</span>
          <textarea
            value={config.text}
            onChange={(event) =>
              onChange({
                ...step,
                config: { ...step.config, text: event.target.value },
              })
            }
            rows={5}
            maxLength={4000}
            placeholder="Write the message. Variables look like {first_name}."
            className={`${inputClass} resize-y`}
          />
        </label>

        <InsertVariable
          {...baseProps}
          onInsert={(key) =>
            onChange({
              ...step,
              config: {
                ...step.config,
                text: appendVariable(config.text, key),
              },
            })
          }
        />
      </div>
    );
  }

  if (step.type === "buttons" || step.type === "quick_replies") {
    const isButtons = step.type === "buttons";
    const config = isButtons
      ? readButtonsConfig(step.config)
      : readQuickRepliesConfig(step.config);
    const items: FlowButton[] =
      step.type === "buttons"
        ? readButtonsConfig(step.config).buttons
        : readQuickRepliesConfig(step.config).replies;
    const listKey = isButtons ? "buttons" : "replies";

    function setItems(next: FlowButton[]) {
      onChange({
        ...step,
        config: { ...step.config, [listKey]: next },
      });
    }

    function updateItem(index: number, button: FlowButton) {
      setItems(items.map((entry, i) => (i === index ? button : entry)));
    }

    return (
      <div className="space-y-3">
        <label className="block">
          <span className={labelClass}>Text (optional)</span>
          <textarea
            value={config.text}
            onChange={(event) =>
              onChange({
                ...step,
                config: { ...step.config, text: event.target.value },
              })
            }
            rows={3}
            maxLength={4000}
            placeholder="Write the message shown with the choices."
            className={`${inputClass} resize-y`}
          />
        </label>

        <InsertVariable
          {...baseProps}
          onInsert={(key) =>
            onChange({
              ...step,
              config: {
                ...step.config,
                text: appendVariable(config.text, key),
              },
            })
          }
        />

        <div className="flex items-center justify-between">
          <span className={labelClass}>
            {isButtons ? "Buttons" : "Quick replies"}
          </span>
          <button
            type="button"
            className={smallButtonClass}
            onClick={() =>
              setItems([
                ...items,
                {
                  label: isButtons ? "Continue" : "Yes",
                  action: { type: "url", url: "" },
                },
              ])
            }
          >
            <IconPlus />
            Add
          </button>
        </div>

        <ul className="space-y-2">
          {items.map((button, index) => (
            <ButtonRow
              key={index}
              {...baseProps}
              button={button}
              index={index}
              flows={flows}
              onChange={(next) => updateItem(index, next)}
              onRemove={() =>
                setItems(items.filter((_entry, i) => i !== index))
              }
            />
          ))}
        </ul>

        {items.length === 0 ? (
          <p className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 py-3 text-center text-[10px] text-zinc-500">
            Add at least one {isButtons ? "button" : "quick reply"}.
          </p>
        ) : null}
      </div>
    );
  }

  if (step.type === "run_flow") {
    const target =
      typeof step.config.flowId === "string" ? step.config.flowId : "";
    const selected = flows.find((flow) => flow.id === target);

    return (
      <div className="space-y-2">
        <label className="block">
          <span className={labelClass}>Flow to run</span>
          <select
            value={target}
            onChange={(event) =>
              onChange({
                ...step,
                config: { ...step.config, flowId: event.target.value },
              })
            }
            className={`${inputClass} !py-1.5 text-xs`}
          >
            <option value="">Choose a flow…</option>
            {flows.map((flow) => (
              <option key={flow.id} value={flow.id}>
                {flow.name}
                {flow.active ? "" : " (inactive)"}
              </option>
            ))}
          </select>
        </label>

        {selected && !selected.active ? (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] leading-4 text-amber-800">
            “{selected.name}” is inactive. Saving is allowed, but this step will
            not run for visitors until that flow is turned on.
          </p>
        ) : null}

        <p className="text-[10px] leading-4 text-zinc-500">
          The other flow runs to its end, then this flow continues.
        </p>
      </div>
    );
  }

  if (
    step.type === "condition" ||
    step.type === "set_variable" ||
    step.type === "ai" ||
    step.type === "api_request"
  ) {
    return (
      <LogicNodeEditor
        botId={botId}
        step={step}
        steps={steps}
        flows={flows}
        currentFlowId={currentFlowId}
        flowVariables={flowVariables}
        onCreateFlowVariable={onCreateFlowVariable}
        onVariableCreated={onVariableCreated}
        onChange={onChange}
      />
    );
  }

  if (
    step.type === "update_contact" ||
    step.type === "send_email" ||
    step.type === "handoff" ||
    step.type === "stripe_checkout"
  ) {
    return (
      <ActionNodeEditor
        botId={botId}
        step={step}
        steps={steps}
        flows={flows}
        currentFlowId={currentFlowId}
        flowVariables={flowVariables}
        onCreateFlowVariable={onCreateFlowVariable}
        onVariableCreated={onVariableCreated}
        onChange={onChange}
      />
    );
  }

  if (
    step.type === "image" ||
    step.type === "gif" ||
    step.type === "video" ||
    step.type === "audio" ||
    step.type === "file" ||
    step.type === "link" ||
    step.type === "card" ||
    step.type === "carousel" ||
    step.type === "list" ||
    step.type === "embed" ||
    step.type === "typing_delay"
  ) {
    return (
      <ContentNodeEditor
        botId={botId}
        step={step}
        flows={flows}
        flowVariables={flowVariables}
        onCreateFlowVariable={onCreateFlowVariable}
        onVariableCreated={onVariableCreated}
        onChange={onChange}
      />
    );
  }

  return (
    <p className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 py-2 text-[10px] leading-4 text-zinc-500">
      This node&apos;s settings arrive with its feature phase. You can still
      place and connect it now.
    </p>
  );
}
