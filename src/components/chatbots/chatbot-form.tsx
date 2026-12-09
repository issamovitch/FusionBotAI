"use client";

import { useState, type FormEvent } from "react";

import { FormDialog } from "@/components/ui/form-dialog";
import { IconPlus } from "@/components/ui/icons";
import type { ChatbotRow } from "@/lib/chatbots";
import { toastSuccess } from "@/lib/toast";

export type AgencyOption = { id: string; email: string };

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-[15px] text-zinc-900 shadow-sm outline-none transition placeholder:text-zinc-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";

const labelClass = "mb-1.5 block text-sm font-medium text-zinc-700";

export function ChatbotDialog({
  mode,
  chatbot,
  agencies,
  isAdmin,
  onClose,
  onSaved,
}: {
  mode: "create" | "edit";
  chatbot?: ChatbotRow;
  agencies: AgencyOption[];
  isAdmin: boolean;
  onClose: () => void;
  onSaved: (chatbot: ChatbotRow) => void;
}) {
  const [name, setName] = useState(chatbot?.name ?? "");
  const [description, setDescription] = useState(chatbot?.description ?? "");
  const [agencyId, setAgencyId] = useState(
    chatbot?.agencyId ?? agencies[0]?.id ?? "",
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSaving(true);

    try {
      const response = await fetch(
        mode === "edit" ? `/api/chatbots/${chatbot?.id}` : "/api/chatbots",
        {
          method: mode === "edit" ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, description, agencyId }),
        },
      );
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        chatbot?: ChatbotRow;
      };

      if (!response.ok || !data.chatbot) {
        setError(data.error || "Could not save this chatbot.");
        return;
      }

      onSaved(data.chatbot);
      toastSuccess(
        mode === "edit"
          ? "Chatbot updated successfully."
          : "Chatbot created successfully.",
      );
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormDialog
      dialogId="chatbot-dialog-title"
      title={mode === "edit" ? "Edit chatbot" : "New chatbot"}
      subtitle={
        mode === "edit"
          ? chatbot?.name
          : "Create a chatbot and assign it to a user."
      }
      onClose={onClose}
      onSubmit={submit}
      error={error}
      saving={saving}
      submitLabel={mode === "edit" ? "Save changes" : "Create chatbot"}
      submitIcon={mode === "create" ? <IconPlus /> : undefined}
    >
      <label className="block">
        <span className={labelClass}>Name</span>
        <input
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
          maxLength={80}
          placeholder="Chatbot name"
          className={inputClass}
        />
      </label>

      <label className="block">
        <span className={labelClass}>User</span>
        <select
          value={agencyId}
          onChange={(event) => setAgencyId(event.target.value)}
          disabled={!isAdmin}
          required
          className={`${inputClass} disabled:cursor-not-allowed disabled:bg-zinc-50 disabled:text-zinc-500`}
        >
          {agencies.length === 0 && <option value="">Choose</option>}
          {agencies.map((agency) => (
            <option key={agency.id} value={agency.id}>
              {agency.email}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className={labelClass}>Description</span>
        <textarea
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          rows={4}
          maxLength={2000}
          placeholder="What is this chatbot for?"
          className={`${inputClass} resize-y`}
        />
      </label>
    </FormDialog>
  );
}
