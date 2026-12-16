"use client";

import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useEdgesState,
  useNodesState,
  useReactFlow,
  type Connection,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent } from "react";

import {
  FlowTargetNodeView,
  START_NODE_ID,
  StartNodeView,
  StepNodeView,
  type BuilderNode,
  type FlowTargetNode,
  type StartNode,
} from "@/components/flows/graph-node";
import { FlowEdge } from "@/components/flows/flow-edge";
import { NodeConfigEditor } from "@/components/flows/node-config-editor";
import { FlowNodeIcon } from "@/components/flows/node-icon";
import { TestChatPanel } from "@/components/flows/test-chat-panel";
import {
  VariablePicker,
} from "@/components/flows/variable-picker";
import {
  Toggle,
  inputClass,
  labelClass,
  deleteButtonClass,
  primaryButtonClass,
  smallButtonClass,
} from "@/components/flows/ui";
import {
  IconAlert,
  IconArrowLeft,
  IconCheck,
  IconCopy,
  IconExitFullscreen,
  IconFullscreen,
  IconPlus,
  IconRedo,
  IconRefresh,
  IconSend,
  IconSettings,
  IconTrash,
  IconUndo,
  IconWarning,
} from "@/components/ui/icons";
import { toastSuccess } from "@/lib/toast";
import { STRIPE_PAYMENT_VARIABLES } from "@/lib/flows/action-config";
import { triggerSummary } from "@/lib/flows/display";
import { validateFlowInput } from "@/lib/flows/flow-validation";
import {
  autoLayout,
  issuesByStep,
  outputLabel,
  outputTarget,
  pruneStepReferences,
  resolveOutputTarget,
  stepOutputs,
} from "@/lib/flows/graph";
import {
  FLOW_NODE_CATEGORY_LABELS,
  FLOW_NODE_META,
  type FlowNodeCategory,
} from "@/lib/flows/nodes";
import { declaredStepVariableKeys } from "@/lib/flows/step-variables";
import {
  FLOW_PARAMETER_TYPES,
  FLOW_PARAMETER_TYPE_LABELS,
  FLOW_STEP_TYPES,
  type FlowBuilderVariables,
  type FlowDetail,
  type FlowDetailContext,
  type FlowIssue,
  type FlowSaveInput,
  type FlowStepBranches,
  type FlowStepSnapshot,
  type FlowStepType,
  type FlowTriggerParameter,
  type FlowTriggerType,
} from "@/lib/flows/types";
import {
  RESERVED_VARIABLE_KEYS,
  VARIABLE_NAME_PATTERN,
  normalizeVariableName,
  reservedVariableDefinitions,
} from "@/lib/flows/variables";

type SaveState = "idle" | "saving" | "error";
type AutosaveStatus = "idle" | "saving" | "saved" | "error";

type VariableData = FlowBuilderVariables;

type BuilderSnapshot = {
  name: string;
  triggerType: FlowTriggerType;
  triggerName: string;
  triggerDescription: string;
  triggerParameters: FlowTriggerParameter[];
  entryKey: string | null;
  startX: number;
  startY: number;
  steps: FlowStepSnapshot[];
};

const NODE_TYPES = {
  flowStep: StepNodeView,
  flowStart: StartNodeView,
  flowTarget: FlowTargetNodeView,
};
const EDGE_TYPES = { flowEdge: FlowEdge };

const START_NODE_WIDTH = 150;
const STEP_NODE_WIDTH = 160;
const NODE_HEIGHT_ESTIMATE = 90;
const NEW_NODE_GAP = 80;
const FLOW_TARGET_OFFSET_X = 190;

const NODE_CATEGORIES: FlowNodeCategory[] = ["content", "logic", "action"];

function newStepKey(): string {
  return `step_${Math.random().toString(36).slice(2, 10)}`;
}

function newParameterKey(): string {
  return `param_${Math.random().toString(36).slice(2, 10)}`;
}

function signatureOf(input: FlowSaveInput): string {
  return JSON.stringify({
    name: input.name,
    triggerType: input.triggerType,
    triggerName: input.triggerName,
    triggerDescription: input.triggerDescription,
    triggerParameters: input.triggerParameters.map((parameter) => [
      parameter.key,
      parameter.name,
      parameter.description,
      parameter.type,
      parameter.variable,
    ]),
    entryKey: input.entryKey,
    startX: Math.round(input.startX),
    startY: Math.round(input.startY),
    steps: input.steps.map((step) => [
      step.key,
      step.type,
      step.nextKey,
      step.branches ?? null,
      step.config,
      Math.round(step.x),
      Math.round(step.y),
    ]),
  });
}

function setOutputTarget(
  step: FlowStepSnapshot,
  output: string,
  target: string | null,
): FlowStepSnapshot {
  if (output === "next") return { ...step, nextKey: target };
  if (
    step.type === "stripe_checkout" &&
    (output === "success" || output === "cancelled")
  ) {
    const field =
      output === "success" ? "afterPaymentFlowId" : "cancelledFlowId";
    return {
      ...step,
      config: { ...step.config, [field]: target ?? "" },
    };
  }
  if (output === "else" || output === "success" || output === "error") {
    return {
      ...step,
      branches: { ...(step.branches ?? {}), [output]: target },
    };
  }
  if (output.startsWith("rule:")) {
    const id = output.slice("rule:".length);
    const rules = (step.branches?.rules ?? []).map((rule) =>
      rule.id === id ? { ...rule, next: target ?? "" } : rule,
    );
    return {
      ...step,
      branches: { ...(step.branches ?? {}), rules },
    };
  }
  return step;
}

export function FlowBuilder(props: {
  botId: string;
  flowId: string;
  onClose: () => void;
  /** Lets the page warn before switching tabs with unsaved edits. */
  onDirtyChange?: (dirty: boolean) => void;
  /** Server-loaded draft context so the builder opens without a fetch. */
  initialContext?: FlowDetailContext;
  /** Server-loaded variable catalogue. */
  initialVariables?: FlowBuilderVariables;
}) {
  return (
    <ReactFlowProvider>
      <FlowBuilderInner {...props} />
    </ReactFlowProvider>
  );
}

function FlowBuilderInner({
  botId,
  flowId,
  onClose,
  onDirtyChange,
  initialContext,
  initialVariables,
}: {
  botId: string;
  flowId: string;
  onClose: () => void;
  onDirtyChange?: (dirty: boolean) => void;
  initialContext?: FlowDetailContext;
  initialVariables?: FlowBuilderVariables;
}) {
  const initialFlow = initialContext?.flow ?? null;
  const [context, setContext] = useState<FlowDetailContext | null>(
    initialContext ?? null,
  );
  const [variables, setVariables] = useState<VariableData>(
    initialVariables ?? {
      attributes: [],
      botVariables: [],
      flowVariableKeys: [],
    },
  );
  const [loading, setLoading] = useState(!initialContext);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState(initialFlow?.name ?? "");
  const [active, setActive] = useState(initialFlow?.active ?? true);
  const [triggerType, setTriggerType] = useState<FlowTriggerType>(
    initialFlow?.triggerType ?? "none",
  );
  const [triggerName, setTriggerName] = useState(
    initialFlow?.triggerName ?? "",
  );
  const [triggerDescription, setTriggerDescription] = useState(
    initialFlow?.triggerDescription ?? "",
  );
  const [triggerParameters, setTriggerParameters] = useState<
    FlowTriggerParameter[]
  >(initialFlow?.triggerParameters ?? []);
  const [entryKey, setEntryKey] = useState<string | null>(
    initialFlow?.entryKey ?? null,
  );
  const [startX, setStartX] = useState(initialFlow?.startX ?? 120);
  const [startY, setStartY] = useState(initialFlow?.startY ?? 60);
  const [steps, setSteps] = useState<FlowStepSnapshot[]>(
    initialFlow?.steps ?? [],
  );

  const [selectedKey, setSelectedKey] = useState<string | null>(START_NODE_ID);
  const [paletteOpen, setPaletteOpen] = useState(true);
  const [testOpen, setTestOpen] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const builderRef = useRef<HTMLDivElement>(null);
  const panTimerRef = useRef<number | null>(null);

  const [publishState, setPublishState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveIssues, setSaveIssues] = useState<FlowIssue[]>([]);
  const [saveWarnings, setSaveWarnings] = useState<FlowIssue[]>([]);
  const [justPublished, setJustPublished] = useState(false);
  const savedTimerRef = useRef<number | null>(null);

  const [savedSignature, setSavedSignature] = useState(
    initialFlow ? signatureOf(initialFlow) : "",
  );
  const [hasUnpublishedChanges, setHasUnpublishedChanges] = useState(
    initialContext?.hasUnpublishedChanges ?? false,
  );
  const [autosaveStatus, setAutosaveStatus] =
    useState<AutosaveStatus>("idle");
  const [autosaveError, setAutosaveError] = useState<string | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const [activeBusy, setActiveBusy] = useState(false);
  const [activeError, setActiveError] = useState<string | null>(null);
  const autosaveTimerRef = useRef<number | null>(null);
  const draftSaveChainRef = useRef<Promise<void>>(Promise.resolve());

  const { fitView, getViewport, setCenter } = useReactFlow();
  const [nodes, setNodes, onNodesChange] = useNodesState<BuilderNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const draft: FlowSaveInput = useMemo(
    () => ({
      name,
      active,
      triggerType,
      triggerName,
      triggerDescription,
      triggerParameters,
      entryKey,
      startX,
      startY,
      steps,
    }),
    [
      name,
      active,
      triggerType,
      triggerName,
      triggerDescription,
      triggerParameters,
      entryKey,
      startX,
      startY,
      steps,
    ],
  );

  const signature = useMemo(() => signatureOf(draft), [draft]);
  const dirty = context !== null && signature !== savedSignature;

  const liveIssues = useMemo(() => {
    if (!context) return [];
    return validateFlowInput(draft, {
      peers: context.peers,
      conversationStartPeers: context.conversationStartPeers,
      flows: context.flows,
      maxTriggers: context.maxTriggers,
    });
  }, [context, draft]);

  const grouped = useMemo(() => issuesByStep(liveIssues), [liveIssues]);

  async function performDraftSave(
    payloadDraft: FlowSaveInput,
    sig: string,
  ): Promise<boolean> {
    setAutosaveStatus("saving");
    setAutosaveError(null);
    try {
      const response = await fetch(
        `/api/chatbots/${botId}/flows/${flowId}/draft`,
        {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: payloadDraft.name,
            triggerType: payloadDraft.triggerType,
            triggerName: payloadDraft.triggerName,
            triggerDescription: payloadDraft.triggerDescription,
            triggerParameters: payloadDraft.triggerParameters,
            entryKey: payloadDraft.entryKey,
            startX: payloadDraft.startX,
            startY: payloadDraft.startY,
            steps: payloadDraft.steps.map((step, index) => ({
              ...step,
              position: index,
            })),
          }),
        },
      );
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        hasUnpublishedChanges?: boolean;
        error?: string;
      };
      if (!response.ok || !data.ok) {
        setAutosaveStatus("error");
        setAutosaveError(data.error || "Could not save the draft.");
        return false;
      }
      setSavedSignature(sig);
      setHasUnpublishedChanges(Boolean(data.hasUnpublishedChanges));
      setAutosaveStatus("saved");
      return true;
    } catch {
      setAutosaveStatus("error");
      setAutosaveError("Network error while saving the draft.");
      return false;
    }
  }

  function enqueueDraftSave(
    payloadDraft: FlowSaveInput,
    sig: string,
  ): Promise<boolean> {
    let saved = false;
    draftSaveChainRef.current = draftSaveChainRef.current.then(async () => {
      saved = await performDraftSave(payloadDraft, sig);
    });
    return draftSaveChainRef.current.then(() => saved);
  }

  async function flushDraftSave(): Promise<boolean> {
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }
    if (signature === savedSignature) {
      await draftSaveChainRef.current;
      return true;
    }
    return enqueueDraftSave(draft, signature);
  }

  function applyFlow(flow: FlowDetail) {
    setName(flow.name);
    setActive(flow.active);
    setTriggerType(flow.triggerType);
    setTriggerName(flow.triggerName);
    setTriggerDescription(flow.triggerDescription);
    setTriggerParameters(flow.triggerParameters);
    setEntryKey(flow.entryKey);
    setStartX(flow.startX);
    setStartY(flow.startY);
    setSteps(flow.steps);
  }

  function applyContext(next: FlowDetailContext) {
    setContext(next);
    applyFlow(next.flow);
    setSavedSignature(signatureOf(next.flow));
    setHasUnpublishedChanges(next.hasUnpublishedChanges);
    setAutosaveStatus("idle");
    setAutosaveError(null);
    setActiveError(null);
    setSelectedKey((current) =>
      current === START_NODE_ID ||
      next.flow.steps.some((step) => step.key === current)
        ? current
        : START_NODE_ID,
    );
  }

  // --- load -----------------------------------------------------------------
  useEffect(() => {
    if (initialContext) {
      // Server already provided the draft context and variables.
      window.setTimeout(() => {
        void fitView({ padding: 0.25, duration: 300 });
      }, 100);
      return;
    }

    let cancelled = false;

    async function load() {
      setLoading(true);
      setLoadError(null);

      try {
        const [flowResponse, variablesResponse] = await Promise.all([
          fetch(`/api/chatbots/${botId}/flows/${flowId}`, {
            cache: "no-store",
          }),
          fetch(`/api/chatbots/${botId}/variables`, { cache: "no-store" }),
        ]);

        const flowData = (await flowResponse.json().catch(() => ({}))) as
          | FlowDetailContext
          | { error?: string };
        if (!flowResponse.ok || !("flow" in flowData)) {
          throw new Error(
            ("error" in flowData && flowData.error) ||
              "Could not load this flow.",
          );
        }

        const variableData = (await variablesResponse
          .json()
          .catch(() => ({}))) as {
          attributes?: VariableData["attributes"];
          botVariables?: VariableData["botVariables"];
          flowVariableKeys?: string[];
        };

        if (cancelled) return;

        setVariables({
          attributes: variableData.attributes ?? [],
          botVariables: variableData.botVariables ?? [],
          flowVariableKeys: variableData.flowVariableKeys ?? [],
        });
        applyContext(flowData);
        setPublishState("idle");
        setLoading(false);

        window.setTimeout(() => {
          void fitView({ padding: 0.25, duration: 300 });
        }, 100);
      } catch (error) {
        if (cancelled) return;
        setLoadError(
          error instanceof Error ? error.message : "Could not load this flow.",
        );
        setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
    // applyContext/applyFlow are stable state setters for this load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botId, flowId, fitView, initialContext]);

  // --- draft autosave -------------------------------------------------------
  useEffect(() => {
    if (loading || !context || signature === savedSignature) return;

    const payloadDraft = draft;
    const sig = signature;
    const timer = window.setTimeout(() => {
      autosaveTimerRef.current = null;
      void enqueueDraftSave(payloadDraft, sig);
    }, 700);
    autosaveTimerRef.current = timer;

    return () => {
      window.clearTimeout(timer);
      if (autosaveTimerRef.current === timer) autosaveTimerRef.current = null;
    };
    // enqueueDraftSave is recreated per render but always appends to the same chain ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [signature, savedSignature, loading, context, draft, botId, flowId]);

  // --- nodes and edges ------------------------------------------------------
  const flowTargetRefs = useMemo(() => {
    if (!context) return [];
    const stepKeys = new Set(steps.map((step) => step.key));
    const refs: Array<{
      id: string;
      source: string;
      sourceHandle: string;
      flowId: string;
      flowName: string;
      active: boolean;
      x: number;
      y: number;
      label: string | undefined;
    }> = [];

    for (const step of steps) {
      const outputs = stepOutputs(step);
      const outputCount = outputs.length;
      const nodeHeight = Math.max(126, outputCount * 28 + 50);
      for (const [index, output] of outputs.entries()) {
        const resolved = resolveOutputTarget(
          step,
          output,
          stepKeys,
          context.flows,
        );
        if (!resolved || resolved.kind !== "flow") continue;
        const flow = context.flows.find((entry) => entry.id === resolved.flowId);
        const ratio = (index + 1) / (outputCount + 1);
        refs.push({
          id: `flowTarget:${step.key}:${output}:${resolved.flowId}`,
          source: step.key,
          sourceHandle: output,
          flowId: resolved.flowId,
          flowName: flow?.name ?? "Deleted flow",
          active: flow?.active ?? false,
          x: step.x + FLOW_TARGET_OFFSET_X,
          y: step.y + Math.round(ratio * nodeHeight) - 14,
          label:
            output === "next" || output === "else"
              ? undefined
              : outputLabel(step, output),
        });
      }
    }

    return refs;
  }, [context, steps]);

  const derivedNodes = useMemo<BuilderNode[]>(() => {
    if (!context) return [];

    const start: StartNode = {
      id: START_NODE_ID,
      type: "flowStart",
      position: { x: startX, y: startY },
      selected: selectedKey === START_NODE_ID,
      draggable: true,
      deletable: false,
      data: {
        name,
        active,
        triggerType,
        summary: triggerSummary({ triggerType, triggerName }),
        issues: grouped.start,
      },
    };

    const flowTargets: FlowTargetNode[] = flowTargetRefs.map((ref) => ({
      id: ref.id,
      type: "flowTarget",
      position: { x: ref.x, y: ref.y },
      draggable: false,
      selectable: false,
      deletable: false,
      data: {
        flowName: ref.flowName,
        active: ref.active,
      },
    }));

    return [
      start,
      ...steps.map((step) => ({
        id: step.key,
        type: "flowStep" as const,
        position: { x: step.x, y: step.y },
        selected: step.key === selectedKey,
        data: {
          step,
          issues: grouped.byStep.get(step.key) ?? [],
        },
      })),
      ...flowTargets,
    ];
  }, [
    context,
    steps,
    flowTargetRefs,
    startX,
    startY,
    selectedKey,
    name,
    active,
    triggerType,
    triggerName,
    grouped,
  ]);

  useEffect(() => {
    setNodes(derivedNodes);
  }, [derivedNodes, setNodes]);

  const derivedEdges = useMemo<Edge[]>(() => {
    const byKey = new Set(steps.map((step) => step.key));
    const result: Edge[] = [];
    const marker = {
      type: MarkerType.ArrowClosed,
      width: 16,
      height: 16,
      color: "#a1a1aa",
    };
    const style = { stroke: "#a1a1aa", strokeWidth: 1.5 };

    if (entryKey && byKey.has(entryKey)) {
      result.push({
        id: `${START_NODE_ID}:entry`,
        source: START_NODE_ID,
        sourceHandle: "next",
        target: entryKey,
        type: "flowEdge",
        style,
        markerEnd: marker,
        selectable: false,
      });
    }

    const flows = context?.flows ?? [];
    for (const step of steps) {
      for (const output of stepOutputs(step)) {
        const resolved = resolveOutputTarget(step, output, byKey, flows);
        if (!resolved || resolved.kind === "missing") continue;

        const label =
          output === "next" || output === "else"
            ? undefined
            : outputLabel(step, output);

        if (resolved.kind === "flow") {
          const ghost = flowTargetRefs.find(
            (ref) =>
              ref.source === step.key &&
              ref.sourceHandle === output &&
              ref.flowId === resolved.flowId,
          );
          if (!ghost) continue;
          result.push({
            id: `${step.key}:${output}`,
            source: step.key,
            sourceHandle: output,
            target: ghost.id,
            targetHandle: "in",
            type: "flowEdge",
            style: {
              stroke: "#8b5cf6",
              strokeWidth: 1.5,
              strokeDasharray: "4 3",
            },
            markerEnd: { ...marker, color: "#8b5cf6" },
            label,
            labelStyle: { fontSize: 10, color: "#7c3aed" },
          });
          continue;
        }

        if (!byKey.has(resolved.key)) continue;
        result.push({
          id: `${step.key}:${output}`,
          source: step.key,
          sourceHandle: output,
          target: resolved.key,
          type: "flowEdge",
          style,
          markerEnd: marker,
          label,
          labelStyle: { fontSize: 10, color: "#71717a" },
        });
      }
    }

    return result;
  }, [steps, entryKey, context, flowTargetRefs]);

  useEffect(() => {
    setEdges(derivedEdges);
  }, [derivedEdges, setEdges]);

  // --- history --------------------------------------------------------------
  const historyRef = useRef<{
    past: BuilderSnapshot[];
    future: BuilderSnapshot[];
  }>({ past: [], future: [] });

  function snapshot(): BuilderSnapshot {
    return JSON.parse(
      JSON.stringify({
        name,
        triggerType,
        triggerName,
        triggerDescription,
        triggerParameters,
        entryKey,
        startX,
        startY,
        steps,
      }),
    ) as BuilderSnapshot;
  }

  function pushHistory() {
    const past = historyRef.current.past;
    past.push(snapshot());
    if (past.length > 60) past.shift();
    historyRef.current.future = [];
  }

  function applySnapshot(value: BuilderSnapshot) {
    setName(value.name);
    setTriggerType(value.triggerType);
    setTriggerName(value.triggerName);
    setTriggerDescription(value.triggerDescription);
    setTriggerParameters(value.triggerParameters);
    setEntryKey(value.entryKey);
    setStartX(value.startX);
    setStartY(value.startY);
    setSteps(value.steps);
    setSelectedKey((current) =>
      current === START_NODE_ID ||
      value.steps.some((step) => step.key === current)
        ? current
        : START_NODE_ID,
    );
  }

  function undo() {
    const past = historyRef.current.past;
    const previous = past.pop();
    if (!previous) return;
    historyRef.current.future.push(snapshot());
    applySnapshot(previous);
  }

  function redo() {
    const future = historyRef.current.future;
    const next = future.pop();
    if (!next) return;
    historyRef.current.past.push(snapshot());
    applySnapshot(next);
  }

  const shortcutsRef = useRef<{ undo: () => void; redo: () => void }>({
    undo: () => {},
    redo: () => {},
  });

  useEffect(() => {
    shortcutsRef.current = { undo, redo };
  });

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName.toLowerCase() ?? "";
      if (
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable
      ) {
        return;
      }
      if (!(event.metaKey || event.ctrlKey)) return;

      if (event.key.toLowerCase() === "z") {
        event.preventDefault();
        if (event.shiftKey) shortcutsRef.current.redo();
        else shortcutsRef.current.undo();
      } else if (event.key.toLowerCase() === "y") {
        event.preventDefault();
        shortcutsRef.current.redo();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // --- dirty warnings -------------------------------------------------------
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    function onBeforeUnload(event: BeforeUnloadEvent) {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  useEffect(() => {
    return () => {
      if (savedTimerRef.current !== null) {
        window.clearTimeout(savedTimerRef.current);
      }
      if (autosaveTimerRef.current !== null) {
        window.clearTimeout(autosaveTimerRef.current);
      }
      if (panTimerRef.current !== null) {
        window.clearTimeout(panTimerRef.current);
      }
    };
  }, []);

  // --- fullscreen ------------------------------------------------------------
  useEffect(() => {
    function onFullscreenChange() {
      if (document.fullscreenElement === builderRef.current) return;
      if (!document.fullscreenElement) setIsFullscreen(false);
    }
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () =>
      document.removeEventListener("fullscreenchange", onFullscreenChange);
  }, []);

  useEffect(() => {
    if (!isFullscreen) return;
    const timer = window.setTimeout(() => {
      void fitView({ padding: 0.25, duration: 200 });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [isFullscreen, fitView]);

  async function toggleFullscreen() {
    const node = builderRef.current;
    if (!node) return;
    if (isFullscreen) {
      if (document.fullscreenElement === node) {
        await document.exitFullscreen().catch(() => undefined);
      }
      setIsFullscreen(false);
      return;
    }
    setIsFullscreen(true);
    try {
      if (!document.fullscreenElement) {
        await node.requestFullscreen();
      }
    } catch {
      // The CSS fullscreen layout still fills the viewport if the browser
      // refuses the Fullscreen API.
    }
  }

  function flashSaved() {
    setJustPublished(true);
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = window.setTimeout(() => {
      setJustPublished(false);
      savedTimerRef.current = null;
    }, 2000);
  }

  // --- graph edits ----------------------------------------------------------
  function firstOpenOutput(step: FlowStepSnapshot): string | null {
    return (
      stepOutputs(step).find(
        (output) => outputTarget(step, output) === null,
      ) ?? null
    );
  }

  function addStep(type: FlowStepType) {
    pushHistory();
    const key = newStepKey();
    const branches: FlowStepBranches | null =
      type === "api_request"
        ? { success: null, error: null }
        : type === "ai"
          ? { success: null, error: null }
          : type === "condition"
            ? { else: null, rules: [] }
            : null;

    // Place the new node just to the right of the whole existing graph,
    // vertically centered on it.
    const bounds = [
      { x: startX, y: startY, width: START_NODE_WIDTH },
      ...steps.map((step) => ({
        x: step.x,
        y: step.y,
        width: STEP_NODE_WIDTH,
      })),
    ];
    const maxRight = Math.max(
      ...bounds.map((entry) => entry.x + entry.width),
    );
    const minTop = Math.min(...bounds.map((entry) => entry.y));
    const maxBottom = Math.max(
      ...bounds.map((entry) => entry.y + NODE_HEIGHT_ESTIMATE),
    );
    const x = Math.round(maxRight + NEW_NODE_GAP);
    const y = Math.round(
      (minTop + maxBottom) / 2 - NODE_HEIGHT_ESTIMATE / 2,
    );

    const step: FlowStepSnapshot = {
      key,
      type,
      position: steps.length,
      x,
      y,
      config: {},
      nextKey: null,
      branches,
    };

    // Connect from the currently selected step when it has an open output;
    // otherwise connect from the last step in the flow that still has one.
    // Condition nodes have multiple explicit outputs, so never auto-link from
    // them (nor when one is the last node) — the user picks the branch target.
    const selectedStep =
      selectedKey && selectedKey !== START_NODE_ID
        ? steps.find((entry) => entry.key === selectedKey) ?? null
        : null;
    const lastStep = steps[steps.length - 1] ?? null;
    const suppressAutoLink =
      selectedStep?.type === "condition" || lastStep?.type === "condition";
    let anchor: FlowStepSnapshot | null = null;
    let anchorOutput: string | null = null;

    if (!suppressAutoLink) {
      if (selectedStep) {
        const open = firstOpenOutput(selectedStep);
        if (open) {
          anchor = selectedStep;
          anchorOutput = open;
        }
      }
      if (!anchor) {
        for (let index = steps.length - 1; index >= 0; index -= 1) {
          const open = firstOpenOutput(steps[index]);
          if (open) {
            anchor = steps[index];
            anchorOutput = open;
            break;
          }
        }
      }
    }

    let linkedSteps = steps;
    let nextEntryKey = entryKey;
    if (anchor && anchorOutput) {
      linkedSteps = steps.map((current) =>
        current.key === anchor.key
          ? setOutputTarget(current, anchorOutput, key)
          : current,
      );
    } else if (!entryKey) {
      nextEntryKey = key;
    }

    setSteps([...linkedSteps, step]);
    if (nextEntryKey !== entryKey) setEntryKey(nextEntryKey);
    setSelectedKey(key);

    // Slowly pan the canvas so the newly added node ends up centered.
    if (panTimerRef.current !== null) {
      window.clearTimeout(panTimerRef.current);
    }
    panTimerRef.current = window.setTimeout(() => {
      panTimerRef.current = null;
      void setCenter(x + STEP_NODE_WIDTH / 2, y + NODE_HEIGHT_ESTIMATE / 2, {
        zoom: getViewport().zoom,
        duration: 650,
      });
    }, 60);
  }

  function connect(connection: Connection) {
    if (!connection.source || !connection.target) return;
    if (connection.target === START_NODE_ID) return;
    if (connection.source === connection.target) return;
    pushHistory();

    if (connection.source === START_NODE_ID) {
      setEntryKey(connection.target);
      return;
    }

    const output = connection.sourceHandle ?? "next";
    setSteps((current) =>
      current.map((step) => {
        if (step.key !== connection.source) return step;
        if (!stepOutputs(step).includes(output)) return step;
        return setOutputTarget(step, output, connection.target);
      }),
    );
  }

  function removeConnection(edge: Edge) {
    pushHistory();
    if (edge.source === START_NODE_ID) {
      setEntryKey((current) => (current === edge.target ? null : current));
      return;
    }
    const output = edge.sourceHandle ?? "next";
    setSteps((current) =>
      current.map((step) =>
        step.key === edge.source ? setOutputTarget(step, output, null) : step,
      ),
    );
  }

  function duplicateStep(key: string) {
    const source = steps.find((step) => step.key === key);
    if (!source) return;
    pushHistory();
    const newKey = newStepKey();
    const config = JSON.parse(JSON.stringify(source.config)) as Record<
      string,
      unknown
    >;
    let branches: FlowStepBranches | null = null;
    if (source.branches) {
      branches = JSON.parse(JSON.stringify(source.branches)) as FlowStepBranches;
      if ("else" in branches) branches.else = null;
      if ("success" in branches) branches.success = null;
      if ("error" in branches) branches.error = null;
      if (branches.rules) {
        branches.rules = branches.rules.map((rule) => ({ ...rule, next: "" }));
      }
    }
    const copy: FlowStepSnapshot = {
      ...source,
      key: newKey,
      position: steps.length,
      x: source.x + 40,
      y: source.y + 80,
      config,
      nextKey: null,
      branches,
    };
    setSteps((current) => [...current, copy]);
    setSelectedKey(newKey);
  }

  function deleteStep(key: string) {
    pushHistory();
    setSteps((current) => pruneStepReferences(current, key).filter(
      (step) => step.key !== key,
    ));
    if (entryKey === key) setEntryKey(null);
    setSelectedKey((current) => (current === key ? null : current));
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    const type = event.dataTransfer.getData(
      "application/fusionbot-flow-node",
    ) as FlowStepType;
    if (!(FLOW_STEP_TYPES as readonly string[]).includes(type)) return;
    addStep(type);
  }

  const onDragOver = useCallback((event: DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }, []);

  // --- settings and trigger edits ------------------------------------------
  function updateStep(key: string, next: FlowStepSnapshot) {
    pushHistory();
    setSteps((current) =>
      current.map((step) => (step.key === key ? next : step)),
    );
  }

  function changeName(value: string) {
    pushHistory();
    setName(value);
  }

  function changeTriggerType(value: FlowTriggerType) {
    pushHistory();
    setTriggerType(value);
  }

  function changeTriggerName(value: string) {
    pushHistory();
    setTriggerName(value);
  }

  function changeTriggerDescription(value: string) {
    pushHistory();
    setTriggerDescription(value);
  }

  function addParameter() {
    pushHistory();
    setTriggerParameters((current) => [
      ...current,
      {
        key: newParameterKey(),
        name: "",
        description: "",
        type: "text",
        variable: "",
      },
    ]);
  }

  function updateParameter(
    key: string,
    patch: Partial<FlowTriggerParameter>,
  ) {
    pushHistory();
    setTriggerParameters((current) =>
      current.map((parameter) =>
        parameter.key === key ? { ...parameter, ...patch } : parameter,
      ),
    );
  }

  function removeParameter(key: string) {
    pushHistory();
    setTriggerParameters((current) =>
      current.filter((parameter) => parameter.key !== key),
    );
  }

  const baseVariableKeys = useMemo(
    () =>
      new Set([
        ...RESERVED_VARIABLE_KEYS,
        ...variables.attributes.map((attribute) => attribute.key),
        ...variables.botVariables.map((variable) => variable.key),
      ]),
    [variables],
  );

  const flowVariables = useMemo(() => {
    const keys = new Map<string, string | undefined>();
    for (const variable of STRIPE_PAYMENT_VARIABLES) {
      keys.set(variable.key, variable.label);
    }
    for (const key of variables.flowVariableKeys) {
      if (!baseVariableKeys.has(key) && !keys.has(key)) keys.set(key, undefined);
    }
    for (const parameter of triggerParameters) {
      if (
        parameter.variable &&
        !baseVariableKeys.has(parameter.variable) &&
        !keys.has(parameter.variable)
      ) {
        keys.set(parameter.variable, undefined);
      }
    }
    for (const key of declaredStepVariableKeys(steps)) {
      if (!baseVariableKeys.has(key) && !keys.has(key)) {
        keys.set(key, undefined);
      }
    }
    return [...keys.entries()].map(([key, label]) => ({
      key,
      ...(label ? { label } : {}),
    }));
  }, [triggerParameters, steps, baseVariableKeys, variables.flowVariableKeys]);

  function noteCreatedVariable(created: {
    kind: "custom_attribute" | "bot_variable";
    key: string;
    name: string;
  }) {
    setVariables((current) => {
      if (created.kind === "custom_attribute") {
        if (current.attributes.some((entry) => entry.key === created.key)) {
          return current;
        }
        return {
          ...current,
          attributes: [
            ...current.attributes,
            { key: created.key, name: created.name },
          ],
        };
      }
      if (current.botVariables.some((entry) => entry.key === created.key)) {
        return current;
      }
      return {
        ...current,
        botVariables: [
          ...current.botVariables,
          { key: created.key, name: created.name },
        ],
      };
    });
  }

  function createFlowVariable(candidate: string): string | null {
    const value = candidate.trim();
    if (!VARIABLE_NAME_PATTERN.test(value)) return null;
    const normalized = normalizeVariableName(value);

    const definitions = [
      ...reservedVariableDefinitions(),
      ...variables.attributes.map((attribute) => ({
        key: attribute.key,
        name: attribute.name,
      })),
      ...variables.botVariables.map((variable) => ({
        key: variable.key,
        name: variable.name,
      })),
      ...variables.flowVariableKeys.map((key) => ({ key, name: key })),
      ...declaredStepVariableKeys(steps).map((key) => ({ key, name: key })),
      ...triggerParameters.map((parameter) => ({
        key: parameter.variable,
        name: parameter.variable,
      })),
    ];

    const conflict = definitions.some(
      (definition) =>
        definition.key &&
        (normalizeVariableName(definition.key) === normalized ||
          normalizeVariableName(definition.name) === normalized),
    );
    return conflict ? null : value;
  }

  // --- save -----------------------------------------------------------------
  function focusIssue(issue: FlowIssue) {
    if (issue.stepKey) setSelectedKey(issue.stepKey);
    else if (issue.scope === "trigger" || issue.scope === "entry") {
      setSelectedKey(START_NODE_ID);
    } else {
      setSelectedKey(null);
    }
  }

  function refreshVariables() {
    void fetch(`/api/chatbots/${botId}/variables`, { cache: "no-store" })
      .then(async (variablesResponse) => {
        const fresh = (await variablesResponse.json().catch(() => ({}))) as {
          attributes?: VariableData["attributes"];
          botVariables?: VariableData["botVariables"];
          flowVariableKeys?: string[];
        };
        setVariables({
          attributes: fresh.attributes ?? [],
          botVariables: fresh.botVariables ?? [],
          flowVariableKeys: fresh.flowVariableKeys ?? [],
        });
      })
      .catch(() => undefined);
  }

  async function publish(): Promise<boolean> {
    if (!context) return false;
    if (publishState === "saving") return false;

    if (liveIssues.length > 0) {
      setSaveIssues(liveIssues);
      setSaveWarnings([]);
      setSaveError(null);
      setPublishState("idle");
      focusIssue(liveIssues[0]);
      return false;
    }

    setPublishState("saving");
    setSaveError(null);
    setSaveIssues([]);
    setSaveWarnings([]);

    const draftSaved = await flushDraftSave();
    if (!draftSaved) {
      setPublishState("error");
      setSaveError(
        autosaveError ||
          "Could not save the draft before publishing. Check your connection.",
      );
      return false;
    }

    try {
      const response = await fetch(
        `/api/chatbots/${botId}/flows/${flowId}/publish`,
        { method: "POST" },
      );

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        flow?: FlowDetail;
        peers?: FlowDetailContext["peers"];
        conversationStartPeers?: FlowDetailContext["conversationStartPeers"];
        flows?: FlowDetailContext["flows"];
        maxTriggers?: number;
        hasUnpublishedChanges?: boolean;
        draftSavedAt?: string | null;
        issues?: FlowIssue[];
        warnings?: FlowIssue[];
        error?: string;
      };

      if (
        !response.ok ||
        !data.flow ||
        !data.peers ||
        !data.conversationStartPeers ||
        !data.flows ||
        data.maxTriggers === undefined
      ) {
        setPublishState("error");
        setSaveError(data.error || "Could not publish this flow.");
        if (data.issues?.length) {
          setSaveIssues(data.issues);
          focusIssue(data.issues[0]);
        }
        return false;
      }

      applyContext({
        flow: data.flow,
        peers: data.peers,
        conversationStartPeers: data.conversationStartPeers,
        flows: data.flows,
        maxTriggers: data.maxTriggers,
        hasUnpublishedChanges: Boolean(data.hasUnpublishedChanges),
        draftSavedAt: data.draftSavedAt ?? null,
      });
      setPublishState("idle");
      setSaveWarnings(data.warnings ?? []);
      flashSaved();
      refreshVariables();
      toastSuccess(
        data.warnings?.length
          ? "Flow published with warnings."
          : "Flow published.",
      );
      return true;
    } catch {
      setPublishState("error");
      setSaveError("Network error while publishing. Check your connection.");
      return false;
    }
  }

  async function discard(): Promise<void> {
    if (!context || discarding) return;
    if (
      !window.confirm(
        "Discard all unpublished changes and reset this flow to the live version?",
      )
    ) {
      return;
    }

    setDiscarding(true);
    setSaveError(null);
    setSaveIssues([]);
    setSaveWarnings([]);
    setAutosaveError(null);
    if (autosaveTimerRef.current !== null) {
      window.clearTimeout(autosaveTimerRef.current);
      autosaveTimerRef.current = null;
    }

    try {
      await draftSaveChainRef.current;
      const response = await fetch(
        `/api/chatbots/${botId}/flows/${flowId}/discard`,
        { method: "POST" },
      );
      const data = (await response.json().catch(() => ({}))) as
        | (FlowDetailContext & { ok?: boolean })
        | { error?: string };
      if (!response.ok || !("flow" in data)) {
        throw new Error(
          ("error" in data && data.error) || "Could not discard the draft.",
        );
      }
      applyContext({
        flow: data.flow,
        peers: data.peers,
        conversationStartPeers: data.conversationStartPeers,
        flows: data.flows,
        maxTriggers: data.maxTriggers,
        hasUnpublishedChanges: Boolean(data.hasUnpublishedChanges),
        draftSavedAt: data.draftSavedAt ?? null,
      });
      setHasUnpublishedChanges(false);
      refreshVariables();
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "Could not discard the draft.",
      );
    } finally {
      setDiscarding(false);
    }
  }

  async function toggleActive(next: boolean): Promise<void> {
    if (activeBusy) return;
    setActiveBusy(true);
    setActiveError(null);
    try {
      const response = await fetch(
        `/api/chatbots/${botId}/flows/${flowId}/active`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ active: next }),
        },
      );
      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        active?: boolean;
        error?: string;
      };
      if (!response.ok || !data.ok) {
        setActiveError(data.error || "Could not change Active.");
        return;
      }
      const value = Boolean(data.active);
      setActive(value);
      setContext((current) =>
        current
          ? {
              ...current,
              flows: current.flows.map((flow) =>
                flow.id === flowId ? { ...flow, active: value } : flow,
              ),
            }
          : current,
      );
    } catch {
      setActiveError("Network error while changing Active.");
    } finally {
      setActiveBusy(false);
    }
  }

  async function handleClose() {
    if (context && signature !== savedSignature) {
      const saved = await flushDraftSave();
      if (
        !saved &&
        !window.confirm("Could not save the draft. Leave anyway?")
      ) {
        return;
      }
    }
    onClose();
  }

  if (loading) {
    return (
      <div className="flex min-h-[420px] items-center justify-center rounded-2xl border border-zinc-200 bg-white text-sm text-zinc-500">
        Loading the builder…
      </div>
    );
  }

  if (loadError || !context) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        <p className="font-semibold">{loadError || "Flow not found."}</p>
        <button
          type="button"
          className={`${smallButtonClass} mt-3`}
          onClick={onClose}
        >
          Back to Flows
        </button>
      </div>
    );
  }

  const selectedStep =
    selectedKey && selectedKey !== START_NODE_ID
      ? steps.find((step) => step.key === selectedKey) ?? null
      : null;
  const isStartSelected = selectedKey === START_NODE_ID;

  return (
    <div>
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 lg:hidden">
        <p className="font-semibold">The flow builder needs a desktop screen.</p>
        <p className="mt-1 text-xs">
          Open this chatbot on a wider window to edit the flow and its trigger.
        </p>
      </div>

      <div
        ref={builderRef}
        className={
          isFullscreen
            ? "fixed inset-0 z-50 flex h-dvh w-screen flex-col overflow-hidden bg-zinc-50 p-3"
            : "hidden lg:block"
        }
      >
        <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 shadow-sm">
          <button
            type="button"
            onClick={() => void handleClose()}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-semibold text-zinc-600 transition hover:bg-zinc-100"
          >
            <IconArrowLeft />
            Flows
          </button>

          <span className="truncate text-sm font-semibold text-zinc-900">
            {name || "Untitled flow"}
          </span>

          {publishState === "error" ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-600">
              <IconAlert /> Publish failed
            </span>
          ) : publishState === "saving" ? (
            <span className="text-[11px] font-medium text-zinc-500">
              Publishing…
            </span>
          ) : null}

          {hasUnpublishedChanges ? (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 ring-1 ring-amber-200">
              Unpublished changes
            </span>
          ) : null}

          {autosaveError ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-600">
              <IconAlert /> Draft save failed
            </span>
          ) : autosaveStatus === "saving" || dirty ? (
            <span className="text-[11px] font-medium text-zinc-500">
              Saving…
            </span>
          ) : autosaveStatus === "saved" ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600">
              <IconCheck /> Draft saved
            </span>
          ) : justPublished ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600">
              <IconCheck /> Published
            </span>
          ) : null}

          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              className={smallButtonClass}
              onClick={() => void toggleFullscreen()}
              title={isFullscreen ? "Exit full screen" : "Full screen"}
              aria-pressed={isFullscreen}
            >
              {isFullscreen ? <IconExitFullscreen /> : <IconFullscreen />}
              {isFullscreen ? "Exit full screen" : "Full screen"}
            </button>
            <button
              type="button"
              className={smallButtonClass}
              onClick={() => undo()}
              title="Undo (Ctrl+Z)"
            >
              <IconUndo />
              Undo
            </button>
            <button
              type="button"
              className={smallButtonClass}
              onClick={() => redo()}
              title="Redo (Ctrl+Shift+Z)"
            >
              <IconRedo />
              Redo
            </button>
            <button
              type="button"
              className={smallButtonClass}
              onClick={() => {
                pushHistory();
                const positions = autoLayout(steps, entryKey);
                setSteps((current) =>
                  current.map((step) => ({
                    ...step,
                    x: positions[step.key]?.x ?? step.x,
                    y: positions[step.key]?.y ?? step.y,
                  })),
                );
                window.setTimeout(() => {
                  void fitView({ padding: 0.25, duration: 300 });
                }, 60);
              }}
              title="Arrange the nodes automatically"
            >
              <IconRefresh />
              Auto layout
            </button>
            <button
              type="button"
              className={testOpen ? primaryButtonClass : smallButtonClass}
              onClick={() => {
                if (testOpen) {
                  setTestOpen(false);
                  return;
                }
                void (async () => {
                  if (await flushDraftSave()) setTestOpen(true);
                })();
              }}
              disabled={publishState === "saving" || discarding}
              title="Run the draft and see why each reply happened"
            >
              <IconSend />
              Test chat
            </button>
            <button
              type="button"
              className={smallButtonClass}
              onClick={() => setSelectedKey(null)}
              title="Flow settings"
            >
              <IconSettings />
              Settings
            </button>
            {hasUnpublishedChanges || dirty ? (
              <button
                type="button"
                className={smallButtonClass}
                onClick={() => void discard()}
                disabled={discarding || publishState === "saving"}
                title="Reset the draft to the live version"
              >
                <IconRefresh />
                {discarding ? "Discarding…" : "Discard"}
              </button>
            ) : null}
            <button
              type="button"
              className={primaryButtonClass}
              onClick={() => void publish()}
              disabled={publishState === "saving" || discarding}
            >
              <IconCheck />
              {publishState === "saving" ? "Publishing…" : "Publish"}
            </button>
          </div>
        </div>

        {saveError ? (
          <p className="mt-2 shrink-0 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {saveError}
          </p>
        ) : null}

        {saveIssues.length > 0 ? (
          <div className="mt-2 shrink-0 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-xs font-bold text-red-700">
                <IconWarning /> Fix these before publishing
              </p>
              <button
                type="button"
                onClick={() => setSaveIssues([])}
                className="text-[11px] font-semibold text-red-600"
              >
                Dismiss
              </button>
            </div>
            <ul className="mt-1 space-y-0.5">
              {saveIssues.slice(0, 12).map((issue, index) => (
                <li key={index}>
                  <button
                    type="button"
                    onClick={() => focusIssue(issue)}
                    className="text-left text-[11px] text-red-700 underline-offset-2 hover:underline"
                  >
                    • {issue.message}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {saveWarnings.length > 0 ? (
          <div className="mt-2 shrink-0 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-xs font-bold text-amber-800">
                <IconWarning /> Published with warnings
              </p>
              <button
                type="button"
                onClick={() => setSaveWarnings([])}
                className="text-[11px] font-semibold text-amber-700"
              >
                Dismiss
              </button>
            </div>
            <ul className="mt-1 space-y-0.5">
              {saveWarnings.slice(0, 12).map((warning, index) => (
                <li key={index}>
                  <button
                    type="button"
                    onClick={() => focusIssue(warning)}
                    className="text-left text-[11px] text-amber-800 underline-offset-2 hover:underline"
                  >
                    • {warning.message}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div
          className={
            isFullscreen
              ? "mt-3 grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_330px] gap-3"
              : "mt-3 grid grid-cols-[minmax(0,1fr)_330px] gap-3"
          }
        >
          <div
            className={`relative overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm ${
              isFullscreen ? "min-h-0" : "h-[680px]"
            }`}
            onDragOver={onDragOver}
            onDrop={onDrop}
          >
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
              edgeTypes={EDGE_TYPES}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onNodeClick={(_event, node) => setSelectedKey(node.id)}
              onPaneClick={() => setSelectedKey(null)}
              onConnect={connect}
              onEdgesDelete={(deleted) => deleted.forEach(removeConnection)}
              onNodesDelete={(deleted) => {
                const removed = new Set(
                  deleted
                    .map((node) => node.id)
                    .filter((id) => id !== START_NODE_ID),
                );
                if (removed.size === 0) return;

                pushHistory();
                let remaining = steps.filter((step) => !removed.has(step.key));
                for (const key of removed) {
                  remaining = pruneStepReferences(remaining, key);
                }
                setSteps(remaining);
                if (entryKey && removed.has(entryKey)) setEntryKey(null);
                if (selectedKey && removed.has(selectedKey)) setSelectedKey(null);
              }}
              onNodeDragStart={() => pushHistory()}
              onNodeDragStop={(_event, node) => {
                if (node.id === START_NODE_ID) {
                  setStartX(Math.round(node.position.x));
                  setStartY(Math.round(node.position.y));
                  return;
                }
                setSteps((current) =>
                  current.map((step) =>
                    step.key === node.id
                      ? { ...step, x: node.position.x, y: node.position.y }
                      : step,
                  ),
                );
              }}
              isValidConnection={(connection) =>
                connection.source !== connection.target &&
                connection.target !== START_NODE_ID
              }
              fitView
              minZoom={0.2}
              maxZoom={1.6}
              proOptions={{ hideAttribution: true }}
            >
              <Background gap={18} size={1} color="#e4e4e7" />
              <Controls showInteractive={false} />
              <MiniMap
                pannable
                zoomable
                nodeStrokeWidth={2}
                className="!bg-white"
              />
            </ReactFlow>

            {testOpen ? (
              <div className="absolute inset-y-2 right-2 z-30 w-[380px] max-w-[calc(100%-1rem)]">
                <TestChatPanel
                  botId={botId}
                  beforeTurn={flushDraftSave}
                  onClose={() => setTestOpen(false)}
                />
              </div>
            ) : null}
          </div>

          <div
            className={`flex flex-col gap-3 ${
              isFullscreen ? "h-full min-h-0" : "h-[680px]"
            }`}
          >
            <div
              className={`flex min-h-0 shrink-0 flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white p-2 shadow-sm ${
                paletteOpen ? "h-1/2" : ""
              }`}
            >
              <button
                type="button"
                onClick={() => setPaletteOpen((open) => !open)}
                className="flex w-full shrink-0 items-center justify-between px-1 py-0.5 text-[11px] font-bold uppercase tracking-wide text-zinc-500"
              >
                Add a node
                <span className="text-zinc-400">
                  {paletteOpen ? "−" : "+"}
                </span>
              </button>

              {paletteOpen ? (
                <div className="mt-1 min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
                  {NODE_CATEGORIES.map((category) => (
                    <div key={category}>
                      <p className="px-1 text-[9px] font-bold uppercase tracking-wide text-zinc-400">
                        {FLOW_NODE_CATEGORY_LABELS[category]}
                      </p>
                      <ul className="mt-1 flex flex-col gap-2">
                        {FLOW_STEP_TYPES.filter(
                          (type) => FLOW_NODE_META[type].category === category,
                        ).map((type) => (
                          <li key={type}>
                            <button
                              type="button"
                              draggable
                              onDragStart={(event) => {
                                event.dataTransfer.setData(
                                  "application/fusionbot-flow-node",
                                  type,
                                );
                                event.dataTransfer.effectAllowed = "move";
                              }}
                              onClick={() => {
                                addStep(type);
                                setPaletteOpen(false);
                              }}
                              title={FLOW_NODE_META[type].hint}
                              className="group flex w-full cursor-grab items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2 py-1 text-left transition hover:border-brand-300 hover:bg-brand-50/40 active:cursor-grabbing"
                            >
                              <FlowNodeIcon
                                type={type}
                                className="text-zinc-400 transition group-hover:text-brand-600"
                              />
                              <span className="block text-[13px] font-semibold text-zinc-800">
                                {FLOW_NODE_META[type].label}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              ) : null}

              {paletteOpen ? (
                <p className="mt-1.5 shrink-0 border-t border-zinc-100 pt-1.5 text-[10px] leading-3 text-zinc-400">
                  Drag onto the canvas or click to add.
                </p>
              ) : null}
            </div>

            <aside className="min-h-0 flex-1 overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
            {isStartSelected ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-zinc-900">
                    Start · trigger
                  </h3>
                  {grouped.start.length > 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                      <IconAlert /> {grouped.start.length}
                    </span>
                  ) : null}
                </div>

                <p className="text-[11px] leading-4 text-zinc-500">
                  Decides what starts this flow. Nodes run from here.
                </p>

                {grouped.start.length > 0 ? (
                  <ul className="space-y-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
                    {grouped.start.map((message) => (
                      <li key={message}>• {message}</li>
                    ))}
                  </ul>
                ) : null}

                <div>
                  <span className={labelClass}>Trigger</span>
                  <div className="flex gap-1 rounded-lg bg-zinc-100 p-0.5">
                    {(
                      [
                        { value: "none", label: "None" },
                        { value: "conversation_start", label: "Conversation start" },
                        { value: "ai", label: "AI" },
                      ] as { value: FlowTriggerType; label: string }[]
                    ).map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => changeTriggerType(option.value)}
                        aria-pressed={triggerType === option.value}
                        className={`flex-1 rounded-md px-1.5 py-1 text-[10px] font-semibold transition ${
                          triggerType === option.value
                            ? "bg-white text-zinc-900 shadow-sm"
                            : "text-zinc-500 hover:text-zinc-700"
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </div>

                {triggerType === "none" ? (
                  <p className="rounded-lg bg-zinc-50 px-3 py-2 text-[11px] leading-4 text-zinc-500">
                    This flow only runs from a button or another flow.
                  </p>
                ) : triggerType === "conversation_start" ? (
                  <p className="rounded-lg bg-zinc-50 px-3 py-2 text-[11px] leading-4 text-zinc-500">
                    Runs on the visitor&apos;s first message of a conversation.
                  </p>
                ) : (
                  <div className="space-y-3">
                    <label className="block">
                      <span className={labelClass}>Trigger name</span>
                      <input
                        value={triggerName}
                        onChange={(event) =>
                          changeTriggerName(event.target.value)
                        }
                        maxLength={80}
                        placeholder="Booking request"
                        className={inputClass}
                      />
                      <span className="mt-1 block text-[10px] text-zinc-400">
                        Natural language, unique for this chatbot. The AI uses
                        it to recognise the trigger.
                      </span>
                    </label>

                    <label className="block">
                      <span className={labelClass}>When to use it</span>
                      <textarea
                        value={triggerDescription}
                        onChange={(event) =>
                          changeTriggerDescription(event.target.value)
                        }
                        rows={3}
                        maxLength={500}
                        placeholder="The visitor wants to book an appointment."
                        className={`${inputClass} resize-y`}
                      />
                    </label>

                    <div>
                      <div className="flex items-center justify-between">
                        <span className={labelClass}>Parameters</span>
                        <button
                          type="button"
                          className={smallButtonClass}
                          onClick={addParameter}
                        >
                          <IconPlus />
                          Add parameter
                        </button>
                      </div>

                      {triggerParameters.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 py-3 text-center text-[10px] leading-4 text-zinc-500">
                          No parameters. The AI can call this trigger right
                          away.
                        </p>
                      ) : (
                        <ul className="space-y-2">
                          {triggerParameters.map((parameter, index) => (
                            <li
                              key={parameter.key}
                              className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/60 p-2.5"
                            >
                              <div className="flex items-center gap-1">
                                <p className="text-[10px] font-bold uppercase tracking-wide text-zinc-500">
                                  Parameter {index + 1}
                                </p>
                                <span className="font-mono text-[9px] text-zinc-400">
                                  {parameter.key}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => removeParameter(parameter.key)}
                                  className="ml-auto rounded p-1 text-zinc-400 transition hover:bg-red-50 hover:text-red-600"
                                  title="Remove parameter"
                                >
                                  <IconTrash />
                                </button>
                              </div>

                              <input
                                value={parameter.name}
                                onChange={(event) =>
                                  updateParameter(parameter.key, {
                                    name: event.target.value,
                                  })
                                }
                                maxLength={80}
                                placeholder="Order number"
                                aria-label="Parameter name"
                                className={`${inputClass} !py-1.5 text-xs`}
                              />

                              <textarea
                                value={parameter.description}
                                onChange={(event) =>
                                  updateParameter(parameter.key, {
                                    description: event.target.value,
                                  })
                                }
                                rows={2}
                                maxLength={300}
                                placeholder="The customer's order number."
                                aria-label="Parameter description"
                                className={`${inputClass} resize-y !py-1.5 text-xs`}
                              />

                              <select
                                value={parameter.type}
                                onChange={(event) =>
                                  updateParameter(parameter.key, {
                                    type: event.target
                                      .value as FlowTriggerParameter["type"],
                                  })
                                }
                                aria-label="Parameter type"
                                className={`${inputClass} !py-1.5 text-xs`}
                              >
                                {FLOW_PARAMETER_TYPES.map((type) => (
                                  <option key={type} value={type}>
                                    {FLOW_PARAMETER_TYPE_LABELS[type]}
                                  </option>
                                ))}
                              </select>

                              <div>
                                <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
                                  Save to variable
                                </span>
                                <VariablePicker
                                  botId={botId}
                                  value={parameter.variable}
                                  onChange={(value) =>
                                    updateParameter(parameter.key, {
                                      variable: value,
                                    })
                                  }
                                  flowVariables={flowVariables}
                                  onCreateFlowVariable={createFlowVariable}
                                  onVariableCreated={noteCreatedVariable}
                                />
                              </div>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  className={smallButtonClass}
                  onClick={() => setSelectedKey(null)}
                >
                  <IconSettings />
                  Flow settings
                </button>
              </div>
            ) : selectedStep ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-zinc-900">
                    {FLOW_NODE_META[selectedStep.type].label}
                  </h3>
                  {grouped.byStep.has(selectedStep.key) ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                      <IconAlert />{" "}
                      {grouped.byStep.get(selectedStep.key)?.length}
                    </span>
                  ) : null}
                </div>

                <p className="text-[11px] leading-4 text-zinc-500">
                  {FLOW_NODE_META[selectedStep.type].hint}
                </p>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className={deleteButtonClass}
                    onClick={() => deleteStep(selectedStep.key)}
                  >
                    <IconTrash />
                    Delete
                  </button>
                  <button
                    type="button"
                    className={smallButtonClass}
                    onClick={() => duplicateStep(selectedStep.key)}
                  >
                    <IconCopy />
                    Duplicate
                  </button>
                </div>

                {grouped.byStep.get(selectedStep.key)?.length ? (
                  <ul className="space-y-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
                    {grouped.byStep.get(selectedStep.key)?.map((message) => (
                      <li key={message}>• {message}</li>
                    ))}
                  </ul>
                ) : null}

                <NodeConfigEditor
                  botId={botId}
                  step={selectedStep}
                  steps={steps}
                  flows={context.flows}
                  currentFlowId={flowId}
                  flowVariables={flowVariables}
                  onCreateFlowVariable={createFlowVariable}
                  onVariableCreated={noteCreatedVariable}
                  onChange={(next) => updateStep(selectedStep.key, next)}
                />
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-zinc-900">
                    Flow settings
                  </h3>
                  {grouped.general.length > 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                      <IconAlert /> {grouped.general.length}
                    </span>
                  ) : null}
                </div>

                {grouped.general.length > 0 ? (
                  <ul className="space-y-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
                    {grouped.general.map((message) => (
                      <li key={message}>• {message}</li>
                    ))}
                  </ul>
                ) : null}

                <label className="block">
                  <span className={labelClass}>Name</span>
                  <input
                    value={name}
                    onChange={(event) => changeName(event.target.value)}
                    maxLength={80}
                    placeholder="Book a demo"
                    className={inputClass}
                  />
                </label>

                <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50/70 px-3 py-2">
                  <div>
                    <p className="text-xs font-semibold text-zinc-700">Active</p>
                    <p className="text-[11px] leading-4 text-zinc-500">
                      Applies immediately. Active is not part of the draft.
                    </p>
                  </div>
                  <Toggle
                    checked={active}
                    disabled={activeBusy}
                    onChange={() => void toggleActive(!active)}
                    label="Flow active"
                  />
                </div>

                {activeError ? (
                  <p
                    role="alert"
                    className="rounded-lg border border-red-200 bg-red-50 px-2.5 py-2 text-[10px] leading-4 text-red-700"
                  >
                    {activeError}
                  </p>
                ) : null}

                <button
                  type="button"
                  className={smallButtonClass}
                  onClick={() => setSelectedKey(START_NODE_ID)}
                >
                  <IconSettings />
                  Edit the trigger on the Start node
                </button>

                <p className="border-t border-zinc-100 pt-2 text-[10px] leading-4 text-zinc-500">
                  Changes autosave to a draft. Visitors keep using the live
                  version until you click Publish.
                </p>
              </div>
            )}
            </aside>
          </div>
        </div>
      </div>
    </div>
  );
}
