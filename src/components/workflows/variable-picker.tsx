"use client";

/**
 * Inserts `{variable}` into the field the agency is editing. Variables come
 * from the Ask steps that can run before the current step.
 */
export function VariablePicker({
  variables,
  onPick,
  className = "",
}: {
  variables: string[];
  onPick: (token: string) => void;
  className?: string;
}) {
  if (variables.length === 0) {
    return (
      <span className={`text-[11px] text-zinc-400 ${className}`}>
        No variables yet — add an Ask step.
      </span>
    );
  }

  return (
    <select
      value=""
      onChange={(event) => {
        const value = event.target.value;
        if (value) onPick(`{${value}}`);
        event.currentTarget.value = "";
      }}
      aria-label="Insert variable"
      className={`max-w-[170px] rounded-md border border-zinc-300 bg-white px-2 py-1 text-[11px] text-zinc-600 shadow-sm outline-none focus:border-brand-500 ${className}`}
    >
      <option value="">Insert variable…</option>
      {variables.map((variable) => (
        <option key={variable} value={variable}>
          {`{${variable}}`}
        </option>
      ))}
    </select>
  );
}
