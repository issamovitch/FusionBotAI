"use client";

import {
  Handle,
  Position,
  useUpdateNodeInternals,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { useEffect } from "react";

import { FlowNodeIcon } from "@/components/flows/node-icon";
import {
  FLOW_NODE_META,
  type FlowNodeCategory,
} from "@/lib/flows/nodes";
import {
  genericStepSummary,
  outputLabel,
  stepOutputs,
} from "@/lib/flows/graph";
import type {
  FlowStepSnapshot,
  FlowTriggerType,
} from "@/lib/flows/types";

export const START_NODE_ID = "__start__";

const CATEGORY_CHIP: Record<FlowNodeCategory, string> = {
  content: "bg-sky-100 text-sky-700 ring-sky-200",
  logic: "bg-violet-100 text-violet-700 ring-violet-200",
  action: "bg-amber-100 text-amber-800 ring-amber-200",
};

export type StepNodeData = {
  step: FlowStepSnapshot;
  issues: string[];
};

export type StepNode = Node<StepNodeData, "flowStep">;

export type StartNodeData = {
  name: string;
  active: boolean;
  triggerType: FlowTriggerType;
  summary: string;
  issues: string[];
};

export type StartNode = Node<StartNodeData, "flowStart">;

export type FlowTargetNodeData = {
  flowName: string;
  active: boolean;
};

export type FlowTargetNode = Node<FlowTargetNodeData, "flowTarget">;

export type BuilderNode = StepNode | StartNode | FlowTargetNode;

function outputTop(index: number, count: number): string {
  if (count <= 1) return "50%";
  return `${Math.round(((index + 1) / (count + 1)) * 100)}%`;
}

export function StartNodeView({ data, selected }: NodeProps<StartNode>) {
  const { active, summary, issues, name } = data;
  const hasErrors = issues.length > 0;

  return (
    <div
      className={`w-[150px] rounded-xl border bg-white text-left shadow-sm transition ${
        selected
          ? "border-brand-500 ring-2 ring-brand-500/25"
          : hasErrors
            ? "border-red-300"
            : "border-zinc-200"
      }`}
    >
      <div className="flex items-center gap-1.5 border-b border-zinc-100 px-3 py-2">
        <span className="flex h-5 w-5 items-center justify-center rounded-full bg-zinc-900 text-[10px] font-bold text-white">
          ▶
        </span>
        <span className="text-xs font-bold uppercase tracking-wide text-zinc-700">
          Start
        </span>
        {hasErrors ? (
          <span className="ml-auto inline-flex items-center rounded-full bg-red-100 px-1.5 py-0.5 text-[9px] font-bold text-red-700 ring-1 ring-red-200">
            {issues.length}
          </span>
        ) : (
          <span
            className={`ml-auto rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ring-1 ${
              active
                ? "bg-emerald-100 text-emerald-700 ring-emerald-200"
                : "bg-zinc-100 text-zinc-500 ring-zinc-200"
            }`}
          >
            {active ? "Active" : "Off"}
          </span>
        )}
      </div>

      <div className="px-3 py-2.5">
        <p className="truncate text-sm font-semibold text-zinc-900">{name}</p>
        <p className="mt-0.5 truncate text-[11px] text-zinc-500" title={summary}>
          {summary}
        </p>
        {hasErrors ? (
          <p className="mt-1.5 line-clamp-2 rounded bg-red-50 px-1.5 py-1 text-[10px] leading-3 text-red-700">
            {issues[0]}
          </p>
        ) : null}
      </div>

      <Handle
        type="source"
        position={Position.Right}
        id="next"
        className="!h-3 !w-3 !border-2 !border-white !bg-zinc-400"
      />
    </div>
  );
}

export function FlowTargetNodeView({ data }: NodeProps<FlowTargetNode>) {
  const { flowName, active } = data;
  return (
    <div className="relative w-[128px] rounded-lg border border-dashed border-violet-300 bg-violet-50/90 px-2 py-1.5 text-left shadow-sm">
      <Handle
        type="target"
        position={Position.Left}
        id="in"
        isConnectable={false}
        className="!h-3 !w-3 !border-2 !border-white !bg-violet-500"
      />
      <p
        className="flex items-center gap-1 truncate text-[10px] font-semibold leading-[14px] text-violet-950"
        title={`Flow: ${flowName}${active ? "" : " (inactive)"}`}
      >
        <span className="shrink-0 rounded bg-violet-100 px-1 text-[8px] font-bold uppercase tracking-wide text-violet-700">
          Flow
        </span>
        <span className="truncate">
          {flowName}
          {active ? "" : " (off)"}
        </span>
      </p>
    </div>
  );
}

export function StepNodeView({ id, data, selected }: NodeProps<StepNode>) {
  const { step, issues } = data;
  const meta = FLOW_NODE_META[step.type];
  const outputs = stepOutputs(step);
  const hasErrors = issues.length > 0;
  const isCondition = step.type === "condition";
  const isStripeCheckout = step.type === "stripe_checkout";
  const hasInlineOutputs = isCondition || isStripeCheckout;
  const outputsKey = outputs.join("|");
  const updateNodeInternals = useUpdateNodeInternals();

  // The hook returns a fresh function each render; only notify React Flow when
  // the node identity or its handles actually change.
  useEffect(() => {
    updateNodeInternals(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, outputsKey]);

  function outputDotClass(output: string): string {
    if (isCondition) {
      return output === "else" ? "!bg-red-500" : "!bg-emerald-500";
    }
    if (isStripeCheckout) {
      if (output === "success") return "!bg-emerald-500";
      if (output === "cancelled") return "!bg-red-500";
    }
    return "!bg-zinc-400";
  }

  function outputLabelClass(output: string): string {
    if (isCondition) {
      return output === "else" ? "text-red-600" : "text-emerald-700";
    }
    if (isStripeCheckout) {
      if (output === "success") return "text-emerald-700";
      if (output === "cancelled") return "text-red-600";
    }
    return "text-zinc-500";
  }

  return (
    <div
      className={`relative w-[160px] rounded-xl border bg-white text-left shadow-sm transition ${
        selected
          ? "border-brand-500 ring-2 ring-brand-500/25"
          : hasErrors
            ? "border-red-300"
            : "border-zinc-200"
      }`}
      style={
        hasInlineOutputs
          ? { minHeight: Math.max(126, outputs.length * 28 + 50) }
          : undefined
      }
    >
      <Handle
        type="target"
        position={Position.Left}
        id="in"
        className="!h-3 !w-3 !border-2 !border-white !bg-zinc-400"
      />

      <div className="flex items-center gap-1.5 border-b border-zinc-100 px-2.5 py-2">
        <span
          className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide ring-1 ${CATEGORY_CHIP[meta.category]}`}
        >
          <FlowNodeIcon type={step.type} className="!h-3 !w-3" />
          {meta.label}
        </span>
        <span className="ml-auto font-mono text-[9px] text-zinc-400">
          {step.key.slice(-6)}
        </span>
        {hasErrors ? (
          <span className="inline-flex items-center rounded-full bg-red-100 px-1.5 py-0.5 text-[9px] font-bold text-red-700 ring-1 ring-red-200">
            {issues.length}
          </span>
        ) : null}
      </div>

      <div className="px-2.5 py-2">
        <p
          className={`line-clamp-2 text-[11px] leading-4 text-zinc-600 ${
            hasInlineOutputs ? "pr-14" : ""
          }`}
        >
          {genericStepSummary(step)}
        </p>
        {hasErrors ? (
          <p className="mt-1.5 line-clamp-2 rounded bg-red-50 px-1.5 py-1 text-[10px] leading-3 text-red-700">
            {issues[0]}
          </p>
        ) : null}
      </div>

      {outputs.length > 0 && !hasInlineOutputs ? (
        <div className="flex items-center justify-end gap-1 border-t border-zinc-100 px-2 py-1">
          {outputs.map((output) => (
            <span
              key={output}
              className="rounded bg-zinc-50 px-1 text-[9px] font-semibold text-zinc-500"
            >
              {outputLabel(step, output)}
            </span>
          ))}
        </div>
      ) : null}

      {hasInlineOutputs
        ? outputs.map((output, index) => (
            <span
              key={`label-${output}`}
              className={`pointer-events-none absolute right-3 -translate-y-1/2 rounded bg-white/90 px-1 text-[9px] font-semibold leading-3 ${outputLabelClass(
                output,
              )}`}
              style={{ top: outputTop(index, outputs.length) }}
            >
              {outputLabel(step, output)}
            </span>
          ))
        : null}

      {outputs.map((output, index) => (
        <Handle
          key={output}
          type="source"
          position={Position.Right}
          id={output}
          style={{ top: outputTop(index, outputs.length) }}
          className={`!h-3 !w-3 !border-2 !border-white ${outputDotClass(
            output,
          )}`}
        />
      ))}
    </div>
  );
}
