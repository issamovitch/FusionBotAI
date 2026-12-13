"use client";

import { useEffect, useState } from "react";

import { IconPlus, IconTrash } from "@/components/ui/icons";
import {
  dangerButtonClass,
  inputClass,
  primaryButtonClass,
  smallButtonClass,
} from "@/components/workflows/ui";
import { toastSuccess } from "@/lib/toast";
import type { BuilderAttribute } from "@/lib/workflows/builder";

const ATTRIBUTE_TYPES = [
  { value: "text", label: "Text" },
  { value: "email", label: "Email" },
  { value: "phone", label: "Phone" },
  { value: "number", label: "Number" },
];

async function fetchAttributes(botId: string): Promise<BuilderAttribute[]> {
  const response = await fetch(`/api/chatbots/${botId}/attributes`, {
    cache: "no-store",
  });
  const data = (await response.json().catch(() => ({}))) as {
    attributes?: BuilderAttribute[];
    error?: string;
  };
  if (!response.ok) throw new Error(data.error || "Could not load attributes.");
  return data.attributes ?? [];
}

function AttributeRow({
  botId,
  attribute,
  onSaved,
  onDeleted,
  onError,
}: {
  botId: string;
  attribute: BuilderAttribute;
  onSaved: (attribute: BuilderAttribute) => void;
  onDeleted: () => void;
  onError: (message: string) => void;
}) {
  const [name, setName] = useState(attribute.name);
  const [type, setType] = useState(attribute.type);
  const [busy, setBusy] = useState(false);
  const [warning, setWarning] = useState<string[] | null>(null);

  const dirty = name.trim() !== attribute.name || type !== attribute.type;

  async function save() {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const response = await fetch(
        `/api/chatbots/${botId}/attributes/${attribute.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: name.trim(), type }),
        },
      );
      const data = (await response.json().catch(() => ({}))) as {
        attribute?: BuilderAttribute;
        error?: string;
      };
      if (!response.ok || !data.attribute) {
        onError(data.error || "Could not save the attribute.");
        return;
      }
      onSaved(data.attribute);
      toastSuccess("Attribute saved.");
    } catch {
      onError("Network error while saving the attribute.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(force = false) {
    setBusy(true);
    try {
      const response = await fetch(
        `/api/chatbots/${botId}/attributes/${attribute.id}${
          force ? "?force=1" : ""
        }`,
        { method: "DELETE" },
      );

      if (response.status === 409) {
        const data = (await response.json().catch(() => ({}))) as {
          usedBy?: string[];
        };
        setWarning(data.usedBy ?? []);
        return;
      }

      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        onError(data.error || "Could not delete the attribute.");
        return;
      }

      toastSuccess("Attribute deleted and its contact values removed.");
      onDeleted();
    } catch {
      onError("Network error while deleting the attribute.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-xl border border-zinc-200 bg-white p-3 shadow-sm">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-[160px] flex-1">
          <span className="mb-1 block text-xs font-semibold text-zinc-600">
            Name
          </span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={60}
            className={inputClass}
          />
        </label>

        <label>
          <span className="mb-1 block text-xs font-semibold text-zinc-600">
            Type
          </span>
          <select
            value={type}
            onChange={(event) => setType(event.target.value)}
            className={inputClass}
          >
            {ATTRIBUTE_TYPES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>

        <button
          type="button"
          className={smallButtonClass}
          disabled={!dirty || busy || !name.trim()}
          onClick={() => void save()}
        >
          Save
        </button>
        <button
          type="button"
          className={smallButtonClass}
          disabled={busy}
          onClick={() => void remove(false)}
          title="Delete this attribute"
        >
          <IconTrash />
          Delete
        </button>

        <span className="w-full font-mono text-[10px] text-zinc-400 sm:w-auto">
          key: {attribute.key}
        </span>
      </div>

      <p className="mt-2 text-[11px] text-zinc-500">
        Available in Ask steps and required fields as “Attribute ·{" "}
        {attribute.name}”.
      </p>

      {warning ? (
        <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
          <p className="font-semibold">
            This attribute is used by {warning.join(", ")}.
          </p>
          <p className="mt-0.5">
            Deleting it leaves those steps saving nowhere. The stored contact
            values will be removed.
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className={dangerButtonClass}
              onClick={() => void remove(true)}
              disabled={busy}
            >
              Delete anyway
            </button>
            <button
              type="button"
              className={smallButtonClass}
              onClick={() => setWarning(null)}
            >
              Keep it
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

export function AttributesPanel({ botId }: { botId: string }) {
  const [attributes, setAttributes] = useState<BuilderAttribute[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [type, setType] = useState("text");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;

    fetchAttributes(botId)
      .then((rows) => {
        if (!cancelled) setAttributes(rows);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setError(
          error instanceof Error ? error.message : "Could not load attributes.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [botId]);

  async function create() {
    if (!name.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/chatbots/${botId}/attributes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: name.trim(), type }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        attribute?: BuilderAttribute;
        error?: string;
      };
      if (!response.ok || !data.attribute) {
        setError(data.error || "Could not create the attribute.");
        return;
      }
      setAttributes((current) => [...current, data.attribute!]);
      setName("");
      toastSuccess("Custom attribute created.");
    } catch {
      setError("Network error while creating the attribute.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-semibold text-zinc-900">
          Custom variables
        </h3>
        <p className="mt-0.5 text-xs leading-5 text-zinc-500">
          Extra fields stored on every contact of this chatbot, like company or
          budget. Use them in Ask steps, required fields and exports.
        </p>
      </div>

      {error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      ) : null}

      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-zinc-200 bg-white p-3 shadow-sm">
        <label className="min-w-[160px] flex-1">
          <span className="mb-1 block text-xs font-semibold text-zinc-600">
            New attribute
          </span>
          <input
            value={name}
            onChange={(event) => setName(event.target.value)}
            maxLength={60}
            placeholder="Company"
            className={inputClass}
            onKeyDown={(event) => {
              if (event.key === "Enter") void create();
            }}
          />
        </label>
        <label>
          <span className="mb-1 block text-xs font-semibold text-zinc-600">
            Type
          </span>
          <select
            value={type}
            onChange={(event) => setType(event.target.value)}
            className={inputClass}
          >
            {ATTRIBUTE_TYPES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className={primaryButtonClass}
          disabled={busy || !name.trim()}
          onClick={() => void create()}
        >
          <IconPlus />
          Add
        </button>
      </div>

      {loading ? (
        <p className="rounded-xl border border-zinc-200 bg-white px-4 py-8 text-center text-sm text-zinc-500">
          Loading attributes…
        </p>
      ) : attributes.length === 0 ? (
        <p className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-4 py-8 text-center text-xs text-zinc-500">
          No custom attributes yet.
        </p>
      ) : (
        <ul className="space-y-2">
          {attributes.map((attribute) => (
            <AttributeRow
              key={attribute.id}
              botId={botId}
              attribute={attribute}
              onError={setError}
              onSaved={(next) =>
                setAttributes((current) =>
                  current.map((entry) =>
                    entry.id === next.id ? next : entry,
                  ),
                )
              }
              onDeleted={() =>
                setAttributes((current) =>
                  current.filter((entry) => entry.id !== attribute.id),
                )
              }
            />
          ))}
        </ul>
      )}
    </div>
  );
}
