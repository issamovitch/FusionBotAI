"use client";

import { Handle, Position, type Node, type NodeProps } from "@xyflow/react";

import {
  OPERATOR_LABELS,
  STEP_TYPE_META,
  TRIGGER_LABELS,
  stepLabel,
  type DraftStep,
} from "@/lib/workflows/builder";
import type { WorkflowTrigger } from "@/lib/workflows/types";

export type StepNodeData = {
  step: DraftStep;
  position_index: number;
  isEntry: boolean;
  issues: string[];
  summary: string;
  /** Visited by the last test turn (canvas path highlight). */
  visited: boolean;
  /** Step the test run is currently waiting on. */
  testing: boolean;
};

export type StepNode = Node<StepNodeData, "workflowStep">;

export type StartNodeData = {
  name: string;
  active: boolean;
  triggerType: WorkflowTrigger;
  summary: string;
  issues: string[];
  /** The last test turn started a run from this trigger. */
  visited: boolean;
  testing: boolean;
};

export type StartNode = Node<StartNodeData, "workflowStart">;

export type BuilderNode = StepNode | StartNode;

/** Virtual node: selecting it opens the trigger settings of the flow. */
export function StartNodeView({ data, selected }: NodeProps<StartNode>) {
  const { active, triggerType, summary, issues, name, visited, testing } = data;
  const hasError = issues.length > 0;

  return (
    <div
      className={`w-[220px] rounded-xl border bg-white text-left shadow-sm transition ${
        selected
          ? "border-brand-500 ring-2 ring-brand-500/25"
          : testing
            ? "border-emerald-500 ring-2 ring-emerald-400/50"
            : visited
              ? "border-emerald-300"
              : hasError
                ? "border-red-300"
                : "border-zinc-200"
      }`}
    >
      <div className="flex items-center gap-2 border-b border-zinc-100 px-3 py-2">
        <span className="inline-flex rounded-full bg-brand-600 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-white">
          Start
        </span>
        <span className="truncate text-[11px] font-semibold text-zinc-500">
          {name}
        </span>
        {!active ? (
          <span className="ml-auto rounded-full bg-zinc-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-zinc-500">
            Off
          </span>
        ) : hasError ? (
          <span
            title={issues.join("\n")}
            className="ml-auto inline-flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white"
          >
            !
          </span>
        ) : null}
      </div>

      <div className="px-3 py-2">
        <p className="text-sm font-semibold text-zinc-900">
          {TRIGGER_LABELS[triggerType]}
        </p>
        <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-zinc-500">
          {summary}
        </p>
        <p className="mt-1 text-[10px] font-medium text-brand-600">
          Click to edit the trigger
        </p>
      </div>

      <Handle
        id="next"
        type="source"
        position={Position.Right}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-brand-500"
      />
    </div>
  );
}

function branchLabel(
  variable: string,
  operator: keyof typeof OPERATOR_LABELS,
  value?: string,
): string {
  const left = variable || "variable";
  const op = OPERATOR_LABELS[operator];
  const right =
    operator === "exists" || operator === "not_exists" ? "" : value ? ` “${value}”` : "";
  return `${left} ${op}${right}`;
}

export function StepNodeView({ data, selected }: NodeProps<StepNode>) {
  const { step, isEntry, issues, summary, visited, testing } = data;
  const meta = STEP_TYPE_META[step.type];
  const rules = step.branches?.rules ?? [];
  const hasError = issues.length > 0;

  const ports =
    step.type === "condition"
      ? [
          ...rules.map((rule, index) => ({
            id: `rule-${index}`,
            label: branchLabel(rule.variable, rule.operator, rule.value),
          })),
          { id: "else", label: "else" },
        ]
      : [];

  return (
    <div
      className={`w-[240px] rounded-xl border bg-white text-left shadow-sm transition ${
        selected
          ? "border-brand-500 ring-2 ring-brand-500/25"
          : testing
            ? "border-emerald-500 ring-2 ring-emerald-400/50"
            : visited
              ? "border-emerald-300"
              : hasError
                ? "border-red-300"
                : "border-zinc-200"
      }`}
    >
      <Handle
        type="target"
        position={Position.Top}
        className="!h-2.5 !w-2.5 !border-2 !border-white !bg-zinc-400"
      />

      <div className="flex items-center gap-2 border-b border-zinc-100 px-3 py-2">
        <span
          className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ring-1 ${meta.chip}`}
        >
          {STEP_TYPE_META[step.type].label}
        </span>
        {isEntry ? (
          <span className="rounded-full bg-brand-600 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-white">
            Entry
          </span>
        ) : null}
        {testing ? (
          <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-emerald-700">
            Running
          </span>
        ) : null}
        {hasError ? (
          <span
            title={issues.join("\n")}
            className="ml-auto inline-flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[10px] font-bold text-white"
          >
            !
          </span>
        ) : null}
      </div>

      <div className="px-3 py-2">
        <p className="truncate text-sm font-semibold text-zinc-900">
          {stepLabel(step)}
        </p>
        <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-zinc-500">
          {summary}
        </p>
      </div>

      {step.type === "condition" ? (
        <div className="space-y-1 border-t border-zinc-100 px-3 py-2">
          {ports.map((port) => (
            <div key={port.id} className="relative">
              <div className="truncate rounded-md bg-zinc-50 px-2 py-1 pr-4 text-[10px] font-medium text-zinc-600">
                {port.label}
              </div>
              <Handle
                id={port.id}
                type="source"
                position={Position.Right}
                style={{ right: -14, top: "50%" }}
                className="!h-2.5 !w-2.5 !border-2 !border-white !bg-violet-500"
              />
            </div>
          ))}
        </div>
      ) : null}

      {step.type === "message" || step.type === "ask" ? (
        <Handle
          id="next"
          type="source"
          position={Position.Bottom}
          className="!h-2.5 !w-2.5 !border-2 !border-white !bg-brand-500"
        />
      ) : null}
    </div>
  );
}
