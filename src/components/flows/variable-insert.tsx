"use client";

import { VariablePicker } from "@/components/flows/variable-picker";
import type { VariableCreated } from "@/components/flows/button-editor";

export function appendVariable(text: string, key: string): string {
  const token = `{${key}}`;
  if (!text) return token;
  return /[\s(]$/.test(text) ? `${text}${token}` : `${text} ${token}`;
}

export function InsertVariable({
  botId,
  flowVariables,
  onCreateFlowVariable,
  onVariableCreated,
  onInsert,
}: {
  botId: string;
  flowVariables: Array<{ key: string; label?: string }>;
  onCreateFlowVariable?: (name: string) => string | null;
  onVariableCreated?: (created: VariableCreated) => void;
  onInsert: (key: string) => void;
}) {
  return (
    <div>
      <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
        Insert a variable
      </span>
      <VariablePicker
        botId={botId}
        value=""
        onChange={(key) => {
          if (key) onInsert(key);
        }}
        flowVariables={flowVariables}
        onCreateFlowVariable={onCreateFlowVariable}
        onVariableCreated={onVariableCreated}
      />
    </div>
  );
}
