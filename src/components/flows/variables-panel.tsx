"use client";

import { useEffect, useState } from "react";

import {
  IconAlert,
  IconCheck,
  IconPencil,
  IconPlus,
  IconTrash,
} from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import {
  dangerButtonClass,
  deleteButtonClass,
  inputClass,
  labelClass,
  primaryButtonClass,
  sectionClass,
  smallButtonClass,
} from "@/components/flows/ui";
import { STRIPE_PAYMENT_VARIABLES } from "@/lib/flows/action-config";
import {
  CONTACT_FIELDS,
  SYSTEM_VARIABLES,
  variableKeyFromName,
} from "@/lib/flows/variables";
import { FLOW_PARAMETER_TYPE_LABELS, FLOW_PARAMETER_TYPES } from "@/lib/flows/types";
import { toastSuccess } from "@/lib/toast";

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

type VariablesResponse = {
  attributes?: AttributeRow[];
  botVariables?: BotVariableRow[];
  error?: string;
};

type RequestError = {
  error: string;
  usedBy?: string[];
};

type DeleteTarget =
  | { kind: "attribute"; row: AttributeRow }
  | { kind: "variable"; row: BotVariableRow };

function VariableKey({ name }: { name: string }) {
  return (
    <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] text-zinc-600">
      {"{"}
      {name}
      {"}"}
    </code>
  );
}

function ReadOnlyRows({
  rows,
}: {
  rows: ReadonlyArray<{ key: string; label: string; description: string }>;
}) {
  return (
    <ul className="divide-y divide-zinc-100">
      {rows.map((row) => (
        <li
          key={row.key}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2"
        >
          <span className="text-sm font-medium text-zinc-800">{row.label}</span>
          <VariableKey name={row.key} />
          <span className="text-[11px] text-zinc-500">{row.description}</span>
          <span className="ml-auto rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
            Built in
          </span>
        </li>
      ))}
    </ul>
  );
}

export function VariablesPanel({ botId }: { botId: string }) {
  const [attributes, setAttributes] = useState<AttributeRow[]>([]);
  const [botVariables, setBotVariables] = useState<BotVariableRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [createAttributeOpen, setCreateAttributeOpen] = useState(false);
  const [newAttributeName, setNewAttributeName] = useState("");
  const [newAttributeType, setNewAttributeType] = useState<string>("text");
  const [creatingAttribute, setCreatingAttribute] = useState(false);
  const [attributeError, setAttributeError] = useState<string | null>(null);

  const [createVariableOpen, setCreateVariableOpen] = useState(false);
  const [newVariableName, setNewVariableName] = useState("");
  const [newVariableValue, setNewVariableValue] = useState("");
  const [creatingVariable, setCreatingVariable] = useState(false);
  const [variableError, setVariableError] = useState<string | null>(null);

  const [editingAttribute, setEditingAttribute] = useState<AttributeRow | null>(
    null,
  );
  const [editAttributeName, setEditAttributeName] = useState("");
  const [editAttributeType, setEditAttributeType] = useState("text");
  const [editAttributeError, setEditAttributeError] = useState<string | null>(
    null,
  );
  const [savingAttribute, setSavingAttribute] = useState(false);

  const [editingVariable, setEditingVariable] = useState<BotVariableRow | null>(
    null,
  );
  const [editVariableName, setEditVariableName] = useState("");
  const [editVariableValue, setEditVariableValue] = useState("");
  const [editVariableError, setEditVariableError] = useState<string | null>(null);
  const [savingVariable, setSavingVariable] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteUsedBy, setDeleteUsedBy] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let cancelled = false;

    fetch(`/api/chatbots/${botId}/variables`, { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as VariablesResponse;
        if (!response.ok) {
          throw new Error(data.error || "Could not load the variables.");
        }
        if (cancelled) return;
        setAttributes(data.attributes ?? []);
        setBotVariables(data.botVariables ?? []);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setLoadError(
          error instanceof Error ? error.message : "Could not load the variables.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [botId]);

  function openCreateAttribute() {
    setNewAttributeName("");
    setNewAttributeType("text");
    setAttributeError(null);
    setCreateAttributeOpen(true);
  }

  function openCreateVariable() {
    setNewVariableName("");
    setNewVariableValue("");
    setVariableError(null);
    setCreateVariableOpen(true);
  }

  function openEditAttribute(attribute: AttributeRow) {
    setEditingAttribute(attribute);
    setEditAttributeName(attribute.name);
    setEditAttributeType(attribute.type);
    setEditAttributeError(null);
  }

  function openEditVariable(variable: BotVariableRow) {
    setEditingVariable(variable);
    setEditVariableName(variable.name);
    setEditVariableValue(variable.value);
    setEditVariableError(null);
  }

  async function createAttribute(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newAttributeName.trim();
    if (!name || creatingAttribute) return;

    setCreatingAttribute(true);
    setAttributeError(null);
    try {
      const response = await fetch(`/api/chatbots/${botId}/attributes`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, type: newAttributeType }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        attribute?: AttributeRow;
        error?: string;
      };
      if (!response.ok || !data.attribute) {
        setAttributeError(data.error || "Could not create the variable.");
        return;
      }

      setAttributes((current) => [...current, data.attribute!]);
      setNewAttributeName("");
      setNewAttributeType("text");
      setCreateAttributeOpen(false);
      toastSuccess("Custom attribute created.");
    } catch {
      setAttributeError("Network error. Please try again.");
    } finally {
      setCreatingAttribute(false);
    }
  }

  async function createBotVariable(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newVariableName.trim();
    if (!name || creatingVariable) return;

    setCreatingVariable(true);
    setVariableError(null);
    try {
      const response = await fetch(`/api/chatbots/${botId}/bot-variables`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, value: newVariableValue }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        variable?: BotVariableRow;
        error?: string;
      };
      if (!response.ok || !data.variable) {
        setVariableError(data.error || "Could not create the variable.");
        return;
      }

      setBotVariables((current) => [...current, data.variable!]);
      setNewVariableName("");
      setNewVariableValue("");
      setCreateVariableOpen(false);
      toastSuccess("Bot variable created.");
    } catch {
      setVariableError("Network error. Please try again.");
    } finally {
      setCreatingVariable(false);
    }
  }

  async function saveAttribute(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingAttribute || savingAttribute) return;
    const name = editAttributeName.trim();
    if (!name) return;

    setSavingAttribute(true);
    setEditAttributeError(null);
    try {
      const response = await fetch(
        `/api/chatbots/${botId}/attributes/${editingAttribute.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, type: editAttributeType }),
        },
      );
      const data = (await response.json().catch(() => ({}))) as {
        attribute?: AttributeRow;
        error?: string;
      };
      if (!response.ok || !data.attribute) {
        setEditAttributeError(data.error || "Could not save the variable.");
        return;
      }

      const saved = data.attribute;
      setAttributes((current) =>
        current.map((entry) => (entry.id === saved.id ? saved : entry)),
      );
      setEditingAttribute(null);
      toastSuccess("Custom attribute saved.");
    } catch {
      setEditAttributeError("Network error. Please try again.");
    } finally {
      setSavingAttribute(false);
    }
  }

  async function saveBotVariable(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingVariable || savingVariable) return;
    const name = editVariableName.trim();
    if (!name) return;

    setSavingVariable(true);
    setEditVariableError(null);
    try {
      const response = await fetch(
        `/api/chatbots/${botId}/bot-variables/${editingVariable.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, value: editVariableValue }),
        },
      );
      const data = (await response.json().catch(() => ({}))) as {
        variable?: BotVariableRow;
        error?: string;
      };
      if (!response.ok || !data.variable) {
        setEditVariableError(data.error || "Could not save the variable.");
        return;
      }

      const saved = data.variable;
      setBotVariables((current) =>
        current.map((entry) => (entry.id === saved.id ? saved : entry)),
      );
      setEditingVariable(null);
      toastSuccess("Bot variable saved.");
    } catch {
      setEditVariableError("Network error. Please try again.");
    } finally {
      setSavingVariable(false);
    }
  }

  function openDelete(target: DeleteTarget) {
    setDeleteTarget(target);
    setDeleteError(null);
    setDeleteUsedBy([]);
  }

  async function remove(force: boolean) {
    if (!deleteTarget || deleting) return;

    const base =
      deleteTarget.kind === "attribute"
        ? `/api/chatbots/${botId}/attributes/${deleteTarget.row.id}`
        : `/api/chatbots/${botId}/bot-variables/${deleteTarget.row.id}`;

    setDeleting(true);
    setDeleteError(null);
    try {
      const response = await fetch(force ? `${base}?force=1` : base, {
        method: "DELETE",
      });
      const data = (await response.json().catch(() => ({}))) as RequestError;

      if (response.status === 409 && data.usedBy?.length) {
        setDeleteUsedBy(data.usedBy);
        return;
      }
      if (!response.ok) {
        setDeleteError(data.error || "Could not delete the variable.");
        return;
      }

      if (deleteTarget.kind === "attribute") {
        setAttributes((current) =>
          current.filter((entry) => entry.id !== deleteTarget.row.id),
        );
      } else {
        setBotVariables((current) =>
          current.filter((entry) => entry.id !== deleteTarget.row.id),
        );
      }
      setDeleteTarget(null);
      toastSuccess("Variable deleted.");
    } catch {
      setDeleteError("Network error. Please try again.");
    } finally {
      setDeleting(false);
    }
  }

  const attributeKeyPreview = variableKeyFromName(newAttributeName);
  const variableKeyPreview = variableKeyFromName(newVariableName);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-base font-semibold text-zinc-900">Variables</h2>
        <p className="mt-1 max-w-3xl text-xs leading-5 text-zinc-500">
          Insert a variable in text with{" "}
          <code className="rounded bg-zinc-100 px-1 py-0.5 font-mono text-[11px]">
            {"{name}"}
          </code>
          . Names are unique for this chatbot across contact fields, system
          variables, custom attributes, bot variables and flow variables.
        </p>
      </div>

      {loadError ? (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
        >
          {loadError}
        </p>
      ) : null}

      <section className={sectionClass}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900">Bot variables</h3>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              One value shared by every visitor, e.g. your support email or
              opening hours.
            </p>
          </div>
          <button
            type="button"
            className={primaryButtonClass}
            onClick={openCreateVariable}
          >
            <IconPlus />
            Add variable
          </button>
        </div>

        {loading ? (
          <p className="mt-4 text-xs text-zinc-500">Loading variables…</p>
        ) : botVariables.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-3 py-8 text-center text-xs text-zinc-500">
            No bot variables yet.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-zinc-200">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/80 text-xs uppercase tracking-wide text-zinc-500">
                  <th className="w-[28%] px-5 py-3.5 font-medium">Name</th>
                  <th className="px-5 py-3.5 font-medium">Variable</th>
                  <th className="px-5 py-3.5 font-medium">Value</th>
                  <th className="px-5 py-3.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {botVariables.map((variable) => (
                  <tr key={variable.id} className="transition hover:bg-zinc-50/70">
                    <td className="px-5 py-3.5 font-medium text-zinc-900">
                      <span className="block max-w-[240px] truncate" title={variable.name}>
                        {variable.name}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5">
                      <VariableKey name={variable.key} />
                    </td>
                    <td className="px-5 py-3.5 text-zinc-600">
                      <span
                        className="block max-w-[320px] truncate"
                        title={variable.value}
                      >
                        {variable.value || "(empty)"}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          className={smallButtonClass}
                          onClick={() => openEditVariable(variable)}
                        >
                          <IconPencil />
                          Edit
                        </button>
                        <button
                          type="button"
                          className={deleteButtonClass}
                          onClick={() =>
                            openDelete({ kind: "variable", row: variable })
                          }
                        >
                          <IconTrash />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={sectionClass}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900">
              Custom attributes
            </h3>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              Extra details stored on each contact, with one value per visitor.
            </p>
          </div>
          <button
            type="button"
            className={primaryButtonClass}
            onClick={openCreateAttribute}
          >
            <IconPlus />
            Add attribute
          </button>
        </div>

        {loading ? (
          <p className="mt-4 text-xs text-zinc-500">Loading variables…</p>
        ) : attributes.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-3 py-8 text-center text-xs text-zinc-500">
            No custom attributes yet.
          </p>
        ) : (
          <div className="mt-3 overflow-x-auto rounded-xl border border-zinc-200">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/80 text-xs uppercase tracking-wide text-zinc-500">
                  <th className="w-[34%] px-5 py-3.5 font-medium">Name</th>
                  <th className="px-5 py-3.5 font-medium">Variable</th>
                  <th className="px-5 py-3.5 font-medium">Type</th>
                  <th className="px-5 py-3.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {attributes.map((attribute) => (
                  <tr key={attribute.id} className="transition hover:bg-zinc-50/70">
                    <td className="px-5 py-3.5 font-medium text-zinc-900">
                      <span className="block max-w-[260px] truncate" title={attribute.name}>
                        {attribute.name}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5">
                      <VariableKey name={attribute.key} />
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="inline-flex rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                        {FLOW_PARAMETER_TYPE_LABELS[
                          attribute.type as keyof typeof FLOW_PARAMETER_TYPE_LABELS
                        ] ?? attribute.type}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          className={smallButtonClass}
                          onClick={() => openEditAttribute(attribute)}
                        >
                          <IconPencil />
                          Edit
                        </button>
                        <button
                          type="button"
                          className={deleteButtonClass}
                          onClick={() =>
                            openDelete({ kind: "attribute", row: attribute })
                          }
                        >
                          <IconTrash />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className={sectionClass}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900">Contact fields</h3>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              Built in and read from the contact. You can write them with
              Update contact or trigger parameters.
            </p>
          </div>
          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-500">
            {CONTACT_FIELDS.length} fields
          </span>
        </div>
        <div className="mt-3">
          <ReadOnlyRows rows={CONTACT_FIELDS} />
        </div>
      </section>

      <section className={sectionClass}>
        <div>
          <h3 className="text-sm font-semibold text-zinc-900">
            Stripe checkout variables
          </h3>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            Available in the flows run after a checkout is paid, fails or is
            cancelled.
          </p>
        </div>
        <div className="mt-3">
          <ReadOnlyRows rows={STRIPE_PAYMENT_VARIABLES} />
        </div>
      </section>

      <section className={sectionClass}>
        <div>
          <h3 className="text-sm font-semibold text-zinc-900">System variables</h3>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            Computed automatically, read only.
          </p>
        </div>
        <div className="mt-3">
          <ReadOnlyRows rows={SYSTEM_VARIABLES} />
        </div>
      </section>

      {createVariableOpen ? (
        <Modal
          onClose={() => {
            if (creatingVariable) return;
            setCreateVariableOpen(false);
            setVariableError(null);
          }}
          labelledBy="create-variable-title"
          widthClass="max-w-md"
        >
          <form onSubmit={createBotVariable} className="p-5">
            <h4
              id="create-variable-title"
              className="text-sm font-semibold text-zinc-900"
            >
              Add bot variable
            </h4>
            <p className="mt-1 text-xs leading-5 text-zinc-500">
              One value shared by every visitor. The placeholder stays fixed
              once created.
            </p>

            <div className="mt-4 space-y-3">
              <label className="block">
                <span className={labelClass}>Name</span>
                <input
                  autoFocus
                  value={newVariableName}
                  onChange={(event) => setNewVariableName(event.target.value)}
                  maxLength={60}
                  placeholder="Support email"
                  disabled={creatingVariable}
                  className={inputClass}
                />
                <span className="mt-1 block h-4 text-[10px] text-zinc-400">
                  {newVariableName.trim() ? (
                    <>
                      Variable: {"{"}
                      {variableKeyPreview}
                      {"}"}
                    </>
                  ) : null}
                </span>
              </label>
              <label className="block">
                <span className={labelClass}>Value</span>
                <input
                  value={newVariableValue}
                  onChange={(event) => setNewVariableValue(event.target.value)}
                  maxLength={2000}
                  placeholder="support@example.com"
                  disabled={creatingVariable}
                  className={inputClass}
                />
              </label>
            </div>

            {variableError ? (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {variableError}
              </p>
            ) : null}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className={smallButtonClass}
                disabled={creatingVariable}
                onClick={() => {
                  setCreateVariableOpen(false);
                  setVariableError(null);
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={primaryButtonClass}
                disabled={creatingVariable || !newVariableName.trim()}
              >
                <IconPlus />
                {creatingVariable ? "Adding…" : "Add variable"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {createAttributeOpen ? (
        <Modal
          onClose={() => {
            if (creatingAttribute) return;
            setCreateAttributeOpen(false);
            setAttributeError(null);
          }}
          labelledBy="create-attribute-title"
          widthClass="max-w-md"
        >
          <form onSubmit={createAttribute} className="p-5">
            <h4
              id="create-attribute-title"
              className="text-sm font-semibold text-zinc-900"
            >
              Add custom attribute
            </h4>
            <p className="mt-1 text-xs leading-5 text-zinc-500">
              An extra detail stored on each contact. The placeholder stays
              fixed once created.
            </p>

            <div className="mt-4 space-y-3">
              <label className="block">
                <span className={labelClass}>Name</span>
                <input
                  autoFocus
                  value={newAttributeName}
                  onChange={(event) => setNewAttributeName(event.target.value)}
                  maxLength={60}
                  placeholder="Company"
                  disabled={creatingAttribute}
                  className={inputClass}
                />
                <span className="mt-1 block h-4 text-[10px] text-zinc-400">
                  {newAttributeName.trim() ? (
                    <>
                      Variable: {"{"}
                      {attributeKeyPreview}
                      {"}"}
                    </>
                  ) : null}
                </span>
              </label>
              <label className="block">
                <span className={labelClass}>Type</span>
                <select
                  value={newAttributeType}
                  onChange={(event) => setNewAttributeType(event.target.value)}
                  disabled={creatingAttribute}
                  className={inputClass}
                >
                  {FLOW_PARAMETER_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {FLOW_PARAMETER_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {attributeError ? (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {attributeError}
              </p>
            ) : null}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className={smallButtonClass}
                disabled={creatingAttribute}
                onClick={() => {
                  setCreateAttributeOpen(false);
                  setAttributeError(null);
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={primaryButtonClass}
                disabled={creatingAttribute || !newAttributeName.trim()}
              >
                <IconPlus />
                {creatingAttribute ? "Adding…" : "Add attribute"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {editingAttribute ? (
        <Modal
          onClose={() => setEditingAttribute(null)}
          labelledBy="edit-attribute-title"
          widthClass="max-w-md"
        >
          <form onSubmit={saveAttribute} className="p-5">
            <h4
              id="edit-attribute-title"
              className="text-sm font-semibold text-zinc-900"
            >
              Edit custom attribute
            </h4>
            <p className="mt-1 text-xs text-zinc-500">
              The placeholder stays {"{"}
              {editingAttribute.key}
              {"}"}; only the display name and type change.
            </p>

            <div className="mt-4 space-y-3">
              <label className="block">
                <span className={labelClass}>Name</span>
                <input
                  autoFocus
                  value={editAttributeName}
                  onChange={(event) => setEditAttributeName(event.target.value)}
                  maxLength={60}
                  className={inputClass}
                />
              </label>
              <label className="block">
                <span className={labelClass}>Type</span>
                <select
                  value={editAttributeType}
                  onChange={(event) => setEditAttributeType(event.target.value)}
                  className={inputClass}
                >
                  {FLOW_PARAMETER_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {FLOW_PARAMETER_TYPE_LABELS[type]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {editAttributeError ? (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {editAttributeError}
              </p>
            ) : null}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className={smallButtonClass}
                onClick={() => setEditingAttribute(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={primaryButtonClass}
                disabled={savingAttribute || !editAttributeName.trim()}
              >
                <IconCheck />
                {savingAttribute ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {editingVariable ? (
        <Modal
          onClose={() => setEditingVariable(null)}
          labelledBy="edit-variable-title"
          widthClass="max-w-md"
        >
          <form onSubmit={saveBotVariable} className="p-5">
            <h4
              id="edit-variable-title"
              className="text-sm font-semibold text-zinc-900"
            >
              Edit bot variable
            </h4>
            <p className="mt-1 text-xs text-zinc-500">
              The placeholder stays {"{"}
              {editingVariable.key}
              {"}"}; only the display name and value change.
            </p>

            <div className="mt-4 space-y-3">
              <label className="block">
                <span className={labelClass}>Name</span>
                <input
                  autoFocus
                  value={editVariableName}
                  onChange={(event) => setEditVariableName(event.target.value)}
                  maxLength={60}
                  className={inputClass}
                />
              </label>
              <label className="block">
                <span className={labelClass}>Value</span>
                <input
                  value={editVariableValue}
                  onChange={(event) => setEditVariableValue(event.target.value)}
                  maxLength={2000}
                  className={inputClass}
                />
              </label>
            </div>

            {editVariableError ? (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {editVariableError}
              </p>
            ) : null}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className={smallButtonClass}
                onClick={() => setEditingVariable(null)}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={primaryButtonClass}
                disabled={savingVariable || !editVariableName.trim()}
              >
                <IconCheck />
                {savingVariable ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

      {deleteTarget ? (
        <Modal
          onClose={() => setDeleteTarget(null)}
          labelledBy="delete-variable-title"
          widthClass="max-w-md"
        >
          <div className="p-5">
            <h4
              id="delete-variable-title"
              className="text-sm font-semibold text-zinc-900"
            >
              Delete “{deleteTarget.row.name}”?
            </h4>

            {deleteUsedBy.length > 0 ? (
              <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
                <p className="flex items-center gap-1.5 font-semibold">
                  <IconAlert /> This variable is used by a flow
                </p>
                <p className="mt-0.5">
                  Used by: {deleteUsedBy.join(", ")}. Deleting it leaves those
                  flows with a missing variable.
                </p>
              </div>
            ) : (
              <p className="mt-1 text-xs leading-5 text-zinc-600">
                {deleteTarget.kind === "attribute"
                  ? "The stored values on every contact are removed too."
                  : "Flows that still reference it will show a missing variable."}
              </p>
            )}

            {deleteError ? (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {deleteError}
              </p>
            ) : null}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className={smallButtonClass}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              {deleteUsedBy.length > 0 ? (
                <button
                  type="button"
                  className={dangerButtonClass}
                  disabled={deleting}
                  onClick={() => void remove(true)}
                >
                  {deleting ? "Deleting…" : "Delete anyway"}
                </button>
              ) : (
                <button
                  type="button"
                  className={dangerButtonClass}
                  disabled={deleting}
                  onClick={() => void remove(false)}
                >
                  <IconTrash />
                  {deleting ? "Deleting…" : "Delete"}
                </button>
              )}
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
