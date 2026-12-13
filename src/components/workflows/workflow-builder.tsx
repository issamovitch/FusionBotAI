"use client";

import {
  Background,
  Controls,
  MarkerType,
  MiniMap,
  Panel,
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
  StartNodeView,
  StepNodeView,
  type BuilderNode,
  type StartNode,
} from "@/components/workflows/graph-node";
import { StepInspector } from "@/components/workflows/step-inspector";
import { TestChatPanel } from "@/components/workflows/test-chat-panel";
import {
  IconAlert,
  IconArrowLeft,
  IconCheck,
  IconPlay,
  IconRefresh,
  IconSend,
  IconSettings,
  IconWarning,
} from "@/components/ui/icons";
import {
  primaryButtonClass,
  smallButtonClass,
} from "@/components/workflows/ui";
import { WorkflowDetailsForm, TriggerSettingsForm } from "@/components/workflows/workflow-settings";
import {
  START_NODE_ID,
  STEP_TYPE_META,
  autoLayout,
  availableVariables,
  cloneConfig,
  emptyBranches,
  emptyConfig,
  issuesByStep,
  pruneReferences,
  reindexSteps,
  stepSummary,
  triggerSummary,
  validateDraft,
  type BuilderAttribute,
  type DraftStep,
  type WorkflowDetail,
  type WorkflowIssue,
  type WorkflowSettings,
  type WorkflowSibling,
  type WorkflowSummary,
} from "@/lib/workflows/builder";
import type { StepBranches, WorkflowStepType } from "@/lib/workflows/types";
import type { TestTrace } from "@/lib/workflows/diagnostics";

type SaveState = "idle" | "saving" | "error";

const PALETTE: { type: WorkflowStepType; hint: string }[] = [
  { type: "message", hint: "Text, cards, buttons, media" },
  { type: "ask", hint: "Collect and validate an answer" },
  { type: "condition", hint: "Branch on a variable" },
  { type: "goto", hint: "Continue in another flow" },
  { type: "end", hint: "Finish the conversation" },
];

/** Defined once: React Flow warns when `nodeTypes` changes identity. */
const NODE_TYPES = { workflowStep: StepNodeView, workflowStart: StartNodeView };

function newKey(): string {
  return `step_${Math.random().toString(36).slice(2, 10)}`;
}

function settingsOf(detail: WorkflowDetail): WorkflowSettings {
  return {
    name: detail.name,
    active: detail.active,
    triggerType: detail.triggerType,
    triggerDescription: detail.triggerDescription,
    keywords: detail.keywords,
    keywordMode: detail.keywordMode,
    requiredFields: detail.requiredFields,
  };
}

function clientSignature(steps: DraftStep[], settings: WorkflowSettings): string {
  return JSON.stringify({
    settings,
    steps: steps.map((step) => [
      step.key,
      step.type,
      step.config,
      step.nextKey,
      step.branches ?? null,
      Math.round(step.x),
      Math.round(step.y),
    ]),
  });
}

function buildEdges(steps: DraftStep[], trace: TestTrace | null = null): Edge[] {
  const keys = new Set(steps.map((step) => step.key));
  const edges: Edge[] = [];

  // Path taken by the last test turn: Start → first step → … → current step.
  const pathKeys = (trace?.stepKeys ?? []).filter((key) => keys.has(key));
  const pathPairs = new Set<string>();
  if (pathKeys.length > 0) {
    pathPairs.add(`${START_NODE_ID}->${pathKeys[0]}`);
  }
  for (let index = 0; index < pathKeys.length - 1; index += 1) {
    pathPairs.add(`${pathKeys[index]}->${pathKeys[index + 1]}`);
  }

  const baseEdge = {
    style: { stroke: "#a1a1aa", strokeWidth: 1.5 },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 16,
      height: 16,
      color: "#a1a1aa",
    },
  };

  const activeEdge = {
    style: { stroke: "#10b981", strokeWidth: 2.5 },
    markerEnd: {
      type: MarkerType.ArrowClosed,
      width: 16,
      height: 16,
      color: "#10b981",
    },
  };

  function edgeLook(source: string, target: string) {
    return pathPairs.has(`${source}->${target}`) ? activeEdge : baseEdge;
  }

  // The Start node always feeds the entry step; the edge is not editable.
  if (steps[0]) {
    edges.push({
      id: `${START_NODE_ID}:entry`,
      source: START_NODE_ID,
      sourceHandle: "next",
      target: steps[0].key,
      type: "smoothstep",
      ...edgeLook(START_NODE_ID, steps[0].key),
      selectable: false,
      deletable: false,
      focusable: false,
    });
  }

  for (const step of steps) {
    if (step.type === "condition") {
      (step.branches?.rules ?? []).forEach((rule, index) => {
        if (!rule.next || !keys.has(rule.next)) return;
        edges.push({
          id: `${step.key}:rule-${index}`,
          source: step.key,
          sourceHandle: `rule-${index}`,
          target: rule.next,
          type: "smoothstep",
          ...edgeLook(step.key, rule.next),
          label: rule.variable || undefined,
          labelStyle: { fontSize: 10, fill: "#71717a" },
          labelBgStyle: { fill: "#ffffff" },
        });
      });

      if (step.branches?.else && keys.has(step.branches.else)) {
        edges.push({
          id: `${step.key}:else`,
          source: step.key,
          sourceHandle: "else",
          target: step.branches.else,
          type: "smoothstep",
          ...edgeLook(step.key, step.branches.else),
          label: "else",
          labelStyle: { fontSize: 10, fill: "#71717a" },
          labelBgStyle: { fill: "#ffffff" },
        });
      }
    }

    if (
      (step.type === "message" || step.type === "ask") &&
      step.nextKey &&
      keys.has(step.nextKey)
    ) {
      edges.push({
        id: `${step.key}:next`,
        source: step.key,
        sourceHandle: "next",
        target: step.nextKey,
        type: "smoothstep",
        ...edgeLook(step.key, step.nextKey),
      });
    }
  }

  return edges;
}

export function WorkflowBuilder(props: {
  botId: string;
  workflowId: string;
  onClose: () => void;
  /** Lets the page warn before switching tabs with unsaved edits. */
  onDirtyChange?: (dirty: boolean) => void;
}) {
  return (
    <ReactFlowProvider>
      <BuilderInner {...props} />
    </ReactFlowProvider>
  );
}

function BuilderInner({
  botId,
  workflowId,
  onClose,
  onDirtyChange,
}: {
  botId: string;
  workflowId: string;
  onClose: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [detail, setDetail] = useState<WorkflowDetail | null>(null);
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  const [siblings, setSiblings] = useState<WorkflowSibling[]>([]);
  const [attributes, setAttributes] = useState<BuilderAttribute[]>([]);
  const [steps, setSteps] = useState<DraftStep[]>([]);
  const [settings, setSettings] = useState<WorkflowSettings | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveIssues, setSaveIssues] = useState<WorkflowIssue[]>([]);
  const [justSaved, setJustSaved] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(true);
  const [testOpen, setTestOpen] = useState(false);
  const [trace, setTrace] = useState<TestTrace | null>(null);

  const { screenToFlowPosition, fitView } = useReactFlow();

  const [nodes, setNodes, onNodesChange] = useNodesState<BuilderNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const ready = detail !== null && settings !== null;
  const signature = useMemo(
    () => (settings ? clientSignature(steps, settings) : ""),
    [steps, settings],
  );

  const [savedSignature, setSavedSignature] = useState("");
  const savedTimerRef = useRef<number | null>(null);

  // --- load -----------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setLoadError(null);
      try {
        const response = await fetch(
          `/api/chatbots/${botId}/workflows/${workflowId}`,
          { cache: "no-store" },
        );
        const data = (await response.json().catch(() => ({}))) as {
          workflow?: WorkflowDetail;
          workflows?: WorkflowSummary[];
          siblings?: WorkflowSibling[];
          attributes?: BuilderAttribute[];
          error?: string;
        };

        if (!response.ok || !data.workflow) {
          throw new Error(data.error || "Could not load this workflow.");
        }
        if (cancelled) return;

        const nextSettings = settingsOf(data.workflow);
        setDetail(data.workflow);
        setWorkflows(data.workflows ?? []);
        setSiblings(data.siblings ?? []);
        setAttributes(data.attributes ?? []);
        setSteps(data.workflow.steps);
        setSettings(nextSettings);
        setSelectedKey(data.workflow.steps[0]?.key ?? null);
        setSavedSignature(
          clientSignature(data.workflow.steps, nextSettings),
        );
        setSaveState("idle");
        setLoading(false);

        window.setTimeout(() => {
          void fitView({ padding: 0.25, duration: 300 });
        }, 80);
      } catch (error) {
        if (cancelled) return;
        setLoadError(
          error instanceof Error ? error.message : "Could not load this workflow.",
        );
        setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [botId, workflowId, fitView]);

  // --- live validation ------------------------------------------------------
  const issues = useMemo(() => {
    if (!settings) return [];
    const self = workflows.find((workflow) => workflow.id === workflowId);
    const validationWorkflows = workflows.map((workflow) => ({
      id: workflow.id,
      name: workflow.id === workflowId ? settings.name : workflow.name,
      triggerType:
        workflow.id === workflowId ? settings.triggerType : workflow.triggerType,
      triggerDescription:
        workflow.id === workflowId
          ? settings.triggerDescription
          : workflow.triggerDescription,
      keywords:
        workflow.id === workflowId ? settings.keywords : workflow.keywords,
      keywordMode:
        workflow.id === workflowId ? settings.keywordMode : workflow.keywordMode,
      active: workflow.id === workflowId ? settings.active : workflow.active,
      gotoTargets:
        workflow.id === workflowId
          ? steps
              .filter((step) => step.type === "goto")
              .map((step) => String(step.config.workflowId ?? ""))
              .filter(Boolean)
          : workflow.gotoTargets,
    }));

    if (!self) {
      validationWorkflows.push({
        id: workflowId,
        name: settings.name,
        triggerType: settings.triggerType,
        triggerDescription: settings.triggerDescription,
        keywords: settings.keywords,
        keywordMode: settings.keywordMode,
        active: settings.active,
        gotoTargets: [],
      });
    }

    return validateDraft({
      steps,
      settings,
      workflows: validationWorkflows,
      attributes,
      currentWorkflowId: workflowId,
    });
  }, [steps, settings, workflows, attributes, workflowId]);

  const { byStep, general, trigger: triggerIssues } = useMemo(
    () => issuesByStep(issues),
    [issues],
  );

  const conflicts = useMemo(
    () =>
      issues
        .filter((issue) => issue.kind === "conflict")
        .map((issue) => issue.message),
    [issues],
  );

  const variables = useMemo(() => {
    const list: string[] = [];
    for (const field of settings?.requiredFields ?? []) {
      if (!list.includes(field.name)) list.push(field.name);
    }
    for (const variable of availableVariables(steps)) {
      if (!list.includes(variable)) list.push(variable);
    }
    return list;
  }, [steps, settings]);

  // --- derived nodes/edges --------------------------------------------------
  useEffect(() => {
    if (!settings) {
      setNodes([]);
      return;
    }

    const entry = steps[0];
    const startNode: StartNode = {
      id: START_NODE_ID,
      type: "workflowStart",
      position: entry
        ? { x: entry.x - 300, y: entry.y }
        : { x: 240, y: 60 },
      selected: selectedKey === START_NODE_ID,
      draggable: false,
      deletable: false,
      data: {
        name: settings.name,
        active: settings.active,
        triggerType: settings.triggerType,
        summary: triggerSummary(settings),
        issues: triggerIssues,
        visited: Boolean(trace?.routed && trace.stepKeys.length > 0),
        testing: false,
      },
    };

    setNodes([
      startNode,
      ...steps.map((step) => ({
        id: step.key,
        type: "workflowStep" as const,
        position: { x: step.x, y: step.y },
        selected: step.key === selectedKey,
        data: {
          step,
          position_index: step.position,
          isEntry: step.key === entry?.key,
          issues: byStep.get(step.key) ?? [],
          summary: stepSummary(step, siblings),
          visited: Boolean(trace?.stepKeys.includes(step.key)),
          testing: trace?.activeStepKey === step.key,
        },
      })),
    ]);
  }, [steps, byStep, triggerIssues, siblings, selectedKey, settings, trace, setNodes]);

  useEffect(() => {
    setEdges(buildEdges(steps, trace));
  }, [steps, trace, setEdges]);

  // --- history --------------------------------------------------------------
  const historyRef = useRef<{
    past: { steps: DraftStep[]; settings: WorkflowSettings }[];
    future: { steps: DraftStep[]; settings: WorkflowSettings }[];
  }>({ past: [], future: [] });
  const lastPushRef = useRef(0);

  function pushHistory(force = false) {
    const now = Date.now();
    if (!force && now - lastPushRef.current < 600) return;
    lastPushRef.current = now;
    if (!settings) return;

    const past = historyRef.current.past;
    past.push({
      steps: JSON.parse(JSON.stringify(steps)) as DraftStep[],
      settings: JSON.parse(JSON.stringify(settings)) as WorkflowSettings,
    });
    if (past.length > 60) past.shift();
    historyRef.current.future = [];
  }

  function applySettings(patch: Partial<WorkflowSettings>, force = false) {
    if (!settings) return;
    pushHistory(force);
    setSettings({ ...settings, ...patch });
  }

  /** Inspector edits: one coalesced undo entry per burst of typing. */
  function updateStep(key: string, next: DraftStep) {
    pushHistory();
    setSteps((current) =>
      current.map((step) => (step.key === key ? next : step)),
    );
  }

  function undo() {
    const history = historyRef.current;
    const previous = history.past.pop();
    if (!previous || !settings) return;
    history.future.push({
      steps: JSON.parse(JSON.stringify(steps)) as DraftStep[],
      settings: JSON.parse(JSON.stringify(settings)) as WorkflowSettings,
    });
    setSteps(previous.steps);
    setSettings(previous.settings);
    lastPushRef.current = Date.now();
  }

  function redo() {
    const history = historyRef.current;
    const next = history.future.pop();
    if (!next || !settings) return;
    history.past.push({
      steps: JSON.parse(JSON.stringify(steps)) as DraftStep[],
      settings: JSON.parse(JSON.stringify(settings)) as WorkflowSettings,
    });
    setSteps(next.steps);
    setSettings(next.settings);
    lastPushRef.current = Date.now();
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
      const editing =
        tag === "input" ||
        tag === "textarea" ||
        tag === "select" ||
        target?.isContentEditable;

      if (editing) return;

      const mod = event.metaKey || event.ctrlKey;
      if (!mod) return;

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

  // --- save -----------------------------------------------------------------
  function flashSaved() {
    setJustSaved(true);
    if (savedTimerRef.current !== null) {
      window.clearTimeout(savedTimerRef.current);
    }
    savedTimerRef.current = window.setTimeout(() => {
      setJustSaved(false);
      savedTimerRef.current = null;
    }, 2000);
  }

  /**
   * Saves the flow and makes it live immediately. Validation errors block the
   * save and are shown on the nodes (they are computed live below).
   */
  const save = async (): Promise<boolean> => {
    if (!settings || !detail) return false;
    if (saveState === "saving") return false;

    const signatureAtSave = clientSignature(steps, settings);
    if (signatureAtSave === savedSignature) {
      flashSaved();
      return true;
    }

    if (issues.length > 0) {
      setSaveIssues(issues);
      setSaveError(null);
      setSaveState("idle");

      // Jump to the first problem so its badge and panel are visible.
      const first = issues[0];
      if (first.stepKey) setSelectedKey(first.stepKey);
      else if (first.scope === "trigger") setSelectedKey(START_NODE_ID);

      return false;
    }

    setSaveState("saving");
    setSaveError(null);
    setSaveIssues([]);

    try {
      const response = await fetch(
        `/api/chatbots/${botId}/workflows/${workflowId}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...settings,
            steps: steps.map((step, index) => ({
              key: step.key,
              type: step.type,
              config: step.config,
              nextKey: step.nextKey,
              branches: step.branches,
              x: step.x,
              y: step.y,
              position: index,
            })),
          }),
        },
      );

      const data = (await response.json().catch(() => ({}))) as {
        ok?: boolean;
        workflow?: WorkflowDetail;
        workflows?: WorkflowSummary[];
        siblings?: WorkflowSibling[];
        attributes?: BuilderAttribute[];
        issues?: WorkflowIssue[];
        error?: string;
      };

      if (!response.ok || !data.workflow) {
        if (data.issues?.length) {
          setSaveIssues(data.issues);
          setSaveState("idle");
          return false;
        }
        setSaveState("error");
        setSaveError(data.error || "Could not save this workflow.");
        return false;
      }

      const nextSettings = settingsOf(data.workflow);
      setDetail(data.workflow);
      setSteps(data.workflow.steps);
      setSettings(nextSettings);
      if (data.workflows) setWorkflows(data.workflows);
      if (data.siblings) setSiblings(data.siblings);
      if (data.attributes) setAttributes(data.attributes);
      setSavedSignature(
        clientSignature(data.workflow.steps, nextSettings),
      );
      setSelectedKey((current) =>
        current === START_NODE_ID ||
        data.workflow!.steps.some((step) => step.key === current)
          ? current
          : data.workflow!.steps[0]?.key ?? null,
      );
      setSaveState("idle");
      flashSaved();
      return true;
    } catch {
      setSaveState("error");
      setSaveError("Network error while saving. Check your connection.");
      return false;
    }
  };

  // --- unload guard ---------------------------------------------------------
  const dirty = ready && signature !== savedSignature;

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
    };
  }, []);

  // --- graph mutations ------------------------------------------------------
  function addStep(type: WorkflowStepType, position?: { x: number; y: number }) {
    if (!settings) return;
    pushHistory(true);

    const key = newKey();
    const origin = position ?? {
      x: 60,
      y: (steps.length + 1) * 170,
    };

    const nextStep: DraftStep = {
      key,
      type,
      position: steps.length,
      x: origin.x,
      y: origin.y,
      config: emptyConfig(type, steps.filter((step) => step.type === "ask").length + 1),
      nextKey: null,
      branches: type === "condition" ? emptyBranches() : null,
    };

    // Convenience: chain from the selected step when it has no successor yet.
    const selected = steps.find((step) => step.key === selectedKey);
    let nextSteps = [...steps, nextStep];

    if (
      selected &&
      (selected.type === "message" || selected.type === "ask") &&
      !selected.nextKey
    ) {
      nextSteps = nextSteps.map((step) =>
        step.key === selected.key ? { ...step, nextKey: key } : step,
      );
    }

    setSteps(reindexSteps(nextSteps));
    setSelectedKey(key);
  }

  function deleteStep(key: string) {
    pushHistory(true);
    const remaining = steps.filter((step) => step.key !== key);
    setSteps(reindexSteps(pruneReferences(remaining, key)));
    if (selectedKey === key) {
      setSelectedKey(remaining[0]?.key ?? null);
    }
  }

  function duplicateStep(step: DraftStep) {
    pushHistory(true);
    const key = newKey();
    const copy: DraftStep = {
      ...step,
      key,
      position: steps.length,
      x: step.x + 40,
      y: step.y + 120,
      config: cloneConfig(step.config),
      branches: step.branches
        ? (JSON.parse(JSON.stringify(step.branches)) as StepBranches)
        : null,
    };
    setSteps(reindexSteps([...steps, copy]));
    setSelectedKey(key);
  }

  function makeEntry(key: string) {
    pushHistory(true);
    const entry = steps.find((step) => step.key === key);
    if (!entry) return;
    setSteps(
      reindexSteps([
        entry,
        ...steps.filter((step) => step.key !== key),
      ]),
    );
  }

  function connect(connection: Connection) {
    if (!connection.source || !connection.target) return;
    if (connection.source === connection.target) return;

    const source = steps.find((step) => step.key === connection.source);
    if (!source) return;

    const handle = connection.sourceHandle ?? "next";
    let nextSteps = steps;

    if (source.type === "condition") {
      if (handle === "else") {
        nextSteps = steps.map((step) =>
          step.key === source.key
            ? {
                ...step,
                branches: { ...step.branches, else: connection.target as string },
              }
            : step,
        );
      } else if (handle.startsWith("rule-")) {
        const index = Number(handle.slice("rule-".length));
        const rules = [...(source.branches?.rules ?? [])];
        if (rules[index]) {
          rules[index] = { ...rules[index], next: connection.target };
          nextSteps = steps.map((step) =>
            step.key === source.key
              ? { ...step, branches: { ...step.branches, rules } }
              : step,
          );
        }
      }
    } else if (source.type === "message" || source.type === "ask") {
      nextSteps = steps.map((step) =>
        step.key === source.key
          ? { ...step, nextKey: connection.target }
          : step,
      );
    }

    if (nextSteps !== steps) {
      pushHistory(true);
      setSteps(nextSteps);
    }
  }

  function removeConnection(edge: Edge) {
    const source = steps.find((step) => step.key === edge.source);
    if (!source) return;

    const handle = edge.sourceHandle ?? "next";
    let nextSteps = steps;

    if (source.type === "condition") {
      if (handle === "else") {
        nextSteps = steps.map((step) =>
          step.key === source.key
            ? { ...step, branches: { ...step.branches, else: undefined } }
            : step,
        );
      } else if (handle.startsWith("rule-")) {
        const index = Number(handle.slice("rule-".length));
        const rules = [...(source.branches?.rules ?? [])];
        if (rules[index]) {
          rules[index] = { ...rules[index], next: "" };
          nextSteps = steps.map((step) =>
            step.key === source.key
              ? { ...step, branches: { ...step.branches, rules } }
              : step,
          );
        }
      }
    } else if (source.type === "message" || source.type === "ask") {
      nextSteps = steps.map((step) =>
        step.key === source.key ? { ...step, nextKey: null } : step,
      );
    }

    if (nextSteps !== steps) {
      pushHistory(true);
      setSteps(nextSteps);
    }
  }

  function handleClose() {
    if (
      dirty &&
      !window.confirm(
        "You have unsaved changes. Leave without saving them?",
      )
    ) {
      return;
    }
    onClose();
  }

  // --- react flow handlers --------------------------------------------------
  const onDragOver = useCallback((event: DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
  }, []);

  const onDrop = useCallback(
    (event: DragEvent) => {
      event.preventDefault();
      const type = event.dataTransfer.getData(
        "application/fusionbot-step",
      ) as WorkflowStepType;
      if (!type || !(type in STEP_TYPE_META)) return;
      const position = screenToFlowPosition({
        x: event.clientX,
        y: event.clientY,
      });
      addStep(type, position);
    },
    // addStep closes over steps/settings/selectedKey; rebuilt when they change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [steps, selectedKey, settings],
  );

  const selectedStep = steps.find((step) => step.key === selectedKey) ?? null;

  if (loading) {
    return (
      <div className="flex min-h-[420px] items-center justify-center rounded-2xl border border-zinc-200 bg-white text-sm text-zinc-500">
        Loading the builder…
      </div>
    );
  }

  if (loadError || !detail || !settings) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-6 text-sm text-red-700">
        <p className="font-semibold">{loadError || "Workflow not found."}</p>
        <button type="button" className={`${smallButtonClass} mt-3`} onClick={onClose}>
          Back to flows
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="lg:hidden rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
        <p className="font-semibold">The workflow builder needs a desktop screen.</p>
        <p className="mt-1 text-xs">
          Open this chatbot on a wider window to edit the flow and its trigger.
          You can still manage variables on smaller screens.
        </p>
      </div>

      <div className="hidden lg:block">
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-zinc-200 bg-white px-3 py-2 shadow-sm">
          <button
            type="button"
            onClick={handleClose}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm font-semibold text-zinc-600 transition hover:bg-zinc-100"
          >
            <IconArrowLeft />
            Flows
          </button>

          <span className="truncate text-sm font-semibold text-zinc-900">
            {settings.name}
          </span>
          {conflicts.length > 0 ? (
            <span
              title={conflicts.join("\n")}
              className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200"
            >
              <IconWarning /> Trigger conflict
            </span>
          ) : null}

          {saveState === "error" ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-red-600">
              <IconAlert /> Not saved
            </span>
          ) : saveState === "saving" ? (
            <span className="text-[11px] font-medium text-zinc-500">
              Saving…
            </span>
          ) : dirty ? (
            <span className="text-[11px] font-medium text-amber-600">
              Unsaved changes
            </span>
          ) : justSaved ? (
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-600">
              <IconCheck /> Saved
            </span>
          ) : null}

          <div className="ml-auto flex items-center gap-1.5">
            <button
              type="button"
              className={testOpen ? primaryButtonClass : smallButtonClass}
              onClick={() => {
                setTestOpen((open) => !open);
                if (testOpen) setTrace(null);
              }}
              title="Chat with this bot and see why each reply happened"
            >
              <IconSend />
              Test chat
            </button>
            <button
              type="button"
              className={smallButtonClass}
              onClick={() => undo()}
              title="Undo (Ctrl+Z)"
            >
              Undo
            </button>
            <button
              type="button"
              className={smallButtonClass}
              onClick={() => redo()}
              title="Redo (Ctrl+Shift+Z)"
            >
              Redo
            </button>
            <button
              type="button"
              className={smallButtonClass}
              onClick={() => {
                pushHistory(true);
                const positions = autoLayout(steps);
                setSteps(
                  reindexSteps(
                    steps.map((step) => ({
                      ...step,
                      x: positions[step.key]?.x ?? step.x,
                      y: positions[step.key]?.y ?? step.y,
                    })),
                  ),
                );
                window.setTimeout(() => {
                  void fitView({ padding: 0.25, duration: 300 });
                }, 60);
              }}
              title="Arrange the graph automatically"
            >
              <IconRefresh />
              Auto layout
            </button>
            <button
              type="button"
              className={smallButtonClass}
              onClick={() => {
                setSelectedKey(null);
                setPaletteOpen(true);
              }}
              title="Workflow settings"
            >
              <IconSettings />
              Settings
            </button>
            <button
              type="button"
              className={primaryButtonClass}
              onClick={() => void save()}
              disabled={saveState === "saving"}
              title="Save and make it live"
            >
              <IconCheck />
              {saveState === "saving" ? "Saving…" : "Save"}
            </button>
          </div>
        </div>

        {saveState === "error" && saveError ? (
          <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {saveError}
          </p>
        ) : null}

        {saveIssues.length > 0 ? (
          <div className="mt-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2.5">
            <div className="flex items-center justify-between">
              <p className="flex items-center gap-1.5 text-xs font-bold text-red-700">
                <IconWarning /> Fix these before saving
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
                    onClick={() => {
                      if (issue.stepKey) setSelectedKey(issue.stepKey);
                      else if (issue.scope === "trigger")
                        setSelectedKey(START_NODE_ID);
                    }}
                    className="text-left text-[11px] text-red-700 underline-offset-2 hover:underline"
                  >
                    • {issue.message}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_340px] gap-3">
          <div
            className="relative h-[640px] overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm"
            onDragOver={onDragOver}
            onDrop={onDrop}
          >
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={NODE_TYPES}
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
                pushHistory(true);
                let remaining = steps.filter((step) => !removed.has(step.key));
                for (const key of removed) {
                  remaining = pruneReferences(remaining, key);
                }
                setSteps(reindexSteps(remaining));
                if (selectedKey && removed.has(selectedKey)) {
                  setSelectedKey(remaining[0]?.key ?? null);
                }
              }}
              onNodeDragStop={(_event, node) => {
                if (node.id === START_NODE_ID) return;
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
              defaultEdgeOptions={{ type: "smoothstep" }}
            >
              <Background gap={18} size={1} color="#e4e4e7" />
              <Controls showInteractive={false} />
              <MiniMap
                pannable
                zoomable
                nodeStrokeWidth={2}
                className="!bg-white"
              />

              <Panel position="top-left">
                <div className="w-[172px] rounded-xl border border-zinc-200 bg-white/95 p-2 shadow-sm backdrop-blur">
                  <button
                    type="button"
                    onClick={() => setPaletteOpen((open) => !open)}
                    className="flex w-full items-center justify-between px-1 py-0.5 text-[11px] font-bold uppercase tracking-wide text-zinc-500"
                  >
                    Add a step
                    <span className="text-zinc-400">{paletteOpen ? "−" : "+"}</span>
                  </button>

                  {paletteOpen ? (
                    <ul className="mt-1 space-y-1">
                      {PALETTE.map((entry) => (
                        <li key={entry.type}>
                          <button
                            type="button"
                            draggable
                            onDragStart={(event) => {
                              event.dataTransfer.setData(
                                "application/fusionbot-step",
                                entry.type,
                              );
                              event.dataTransfer.effectAllowed = "move";
                            }}
                            onClick={() =>
                              addStep(entry.type, {
                                x: 60 + Math.random() * 120,
                                y: 80 + steps.length * 60,
                              })
                            }
                            className="w-full cursor-grab rounded-lg border border-zinc-200 bg-white px-2 py-1.5 text-left transition hover:border-brand-300 hover:bg-brand-50/40 active:cursor-grabbing"
                          >
                            <span className="block text-[11px] font-semibold text-zinc-800">
                              {STEP_TYPE_META[entry.type].label}
                            </span>
                            <span className="block text-[10px] leading-3 text-zinc-500">
                              {entry.hint}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : null}

                  <p className="mt-1.5 border-t border-zinc-100 pt-1.5 text-[10px] leading-3 text-zinc-400">
                    Drag onto the canvas or click to add.
                  </p>
                </div>
              </Panel>
            </ReactFlow>

            {testOpen ? (
              <div className="absolute inset-y-2 right-2 z-30 w-[370px] max-w-[calc(100%-1rem)]">
                <TestChatPanel
                  botId={botId}
                  variant="overlay"
                  onClose={() => {
                    setTestOpen(false);
                    setTrace(null);
                  }}
                  onTrace={setTrace}
                />
              </div>
            ) : null}
          </div>

          <aside className="h-[640px] overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
            {selectedKey === START_NODE_ID ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-zinc-900">
                    Start · trigger
                  </h3>
                  {triggerIssues.length > 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                      <IconAlert /> {triggerIssues.length}
                    </span>
                  ) : null}
                </div>

                <p className="text-[11px] leading-4 text-zinc-500">
                  Decides what starts this flow and which values it needs before
                  the first step runs.
                </p>

                {triggerIssues.length > 0 ? (
                  <ul className="space-y-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
                    {triggerIssues.map((message) => (
                      <li key={message}>• {message}</li>
                    ))}
                  </ul>
                ) : null}

                <TriggerSettingsForm
                  value={settings}
                  attributes={attributes}
                  onChange={(patch) => applySettings(patch)}
                />
              </div>
            ) : selectedStep ? (
              <StepInspector
                step={selectedStep}
                index={steps.findIndex((step) => step.key === selectedStep.key)}
                isEntry={selectedStep.key === steps[0]?.key}
                steps={steps}
                siblings={siblings}
                attributes={attributes}
                variables={variables}
                issues={byStep.get(selectedStep.key) ?? []}
                onChange={(next) => updateStep(selectedStep.key, next)}
                onDelete={() => deleteStep(selectedStep.key)}
                onDuplicate={() => duplicateStep(selectedStep)}
                onMakeEntry={() => makeEntry(selectedStep.key)}
              />
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-zinc-900">
                    Workflow settings
                  </h3>
                  {general.length > 0 ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-700">
                      <IconAlert /> {general.length}
                    </span>
                  ) : null}
                </div>

                {general.length > 0 ? (
                  <ul className="space-y-1 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11px] text-red-700">
                    {general.map((message) => (
                      <li key={message}>• {message}</li>
                    ))}
                  </ul>
                ) : null}

                <WorkflowDetailsForm value={settings} onChange={applySettings} />

                <button
                  type="button"
                  className={smallButtonClass}
                  onClick={() => setSelectedKey(START_NODE_ID)}
                >
                  <IconPlay />
                  Edit the trigger on the Start node
                </button>

                <div className="border-t border-zinc-200 pt-3 text-[11px] text-zinc-500">
                  Custom attributes are managed in the{" "}
                  <span className="font-semibold text-zinc-700">Variables</span>{" "}
                  tab.
                </div>
              </div>
            )}

            {selectedStep || selectedKey === START_NODE_ID ? (
              <div className="mt-4 border-t border-zinc-100 pt-3">
                <button
                  type="button"
                  className={smallButtonClass}
                  onClick={() => setSelectedKey(null)}
                >
                  <IconSettings />
                  Workflow settings
                </button>
              </div>
            ) : null}
          </aside>
        </div>
      </div>
    </div>
  );
}
