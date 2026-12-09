"use client";

import { useMemo, useState, type FormEvent, type ReactNode } from "react";

import { planLabel } from "@/lib/plans";
import { ROLE_BADGES, ROLE_LABELS } from "@/lib/roles";
import type { SessionRole } from "@/lib/session-token";
import type { AdminUserRow } from "@/lib/users";
import { Modal } from "@/components/ui/modal";
import { FormDialog } from "@/components/ui/form-dialog";
import {
  IconBuilding,
  IconCheck,
  IconGrid,
  IconPencil,
  IconPlus,
  IconSearch,
  IconShield,
  IconTrash,
  IconUserPlus,
  IconWarning,
  IconX,
} from "@/components/ui/icons";
import { toastSuccess } from "@/lib/toast";

type Props = {
  initialUsers: AdminUserRow[];
  currentUserId: string;
};

type DialogState =
  | { mode: "create" }
  | { mode: "edit"; user: AdminUserRow }
  | { mode: "delete"; user: AdminUserRow }
  | null;

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-[15px] text-zinc-900 shadow-sm outline-none transition placeholder:text-zinc-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";

const labelClass = "mb-1.5 block text-sm font-medium text-zinc-700";

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

function RoleBadge({ role }: { role: SessionRole }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${ROLE_BADGES[role]}`}
    >
      {ROLE_LABELS[role]}
    </span>
  );
}

export function UserManager({ initialUsers, currentUserId }: Props) {
  const [users, setUsers] = useState(initialUsers);
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<"all" | SessionRole>("all");
  const [dialog, setDialog] = useState<DialogState>(null);

  const counts = useMemo(
    () => ({
      all: users.length,
      admin: users.filter((user) => user.role === "admin").length,
      agency: users.filter((user) => user.role === "agency").length,
    }),
    [users],
  );

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return users.filter((user) => {
      if (roleFilter !== "all" && user.role !== roleFilter) return false;
      if (!needle) return true;
      return user.email.toLowerCase().includes(needle);
    });
  }, [users, query, roleFilter]);

  function handleSaved(saved: AdminUserRow) {
    setUsers((current) => {
      const exists = current.some((row) => row.id === saved.id);
      return exists
        ? current.map((row) => (row.id === saved.id ? saved : row))
        : [...current, saved];
    });
    setDialog(null);
  }

  function handleDeleted(id: string) {
    setUsers((current) => current.filter((row) => row.id !== id));
    setDialog(null);
  }

  const filters: {
    id: "all" | SessionRole;
    label: string;
    icon: ReactNode;
  }[] = [
    { id: "all", label: `All ${counts.all}`, icon: <IconGrid /> },
    { id: "admin", label: `Admins ${counts.admin}`, icon: <IconShield /> },
    {
      id: "agency",
      label: `Agencies ${counts.agency}`,
      icon: <IconBuilding />,
    },
  ];

  return (
    <>
      <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-zinc-200 px-4 py-4 lg:flex-row lg:items-center lg:justify-between sm:px-5">
          <div className="flex flex-wrap items-center gap-1.5">
            {filters.map((filter) => {
              const active = roleFilter === filter.id;
              return (
                <button
                  key={filter.id}
                  type="button"
                  onClick={() => setRoleFilter(filter.id)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? "bg-brand-600 text-white shadow-sm"
                      : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
                  }`}
                >
                  {filter.icon}
                  {filter.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <label className="relative block">
              <span className="sr-only">Search users</span>
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400">
                <IconSearch />
              </span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search email"
                className="w-full rounded-lg border border-zinc-300 bg-white py-2 pl-9 pr-3 text-sm text-zinc-900 shadow-sm outline-none transition placeholder:text-zinc-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 sm:w-60"
              />
            </label>

            <button
              type="button"
              onClick={() => setDialog({ mode: "create" })}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
            >
              <IconPlus />
              New user
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50/80 text-xs uppercase tracking-wide text-zinc-500">
                <th className="px-5 py-3 font-medium">User</th>
                <th className="px-5 py-3 font-medium">Role</th>
                <th className="px-5 py-3 font-medium">Plan</th>
                <th className="px-5 py-3 font-medium">Bots</th>
                <th className="px-5 py-3 font-medium">Joined</th>
                <th className="px-5 py-3 font-medium">Last sign-in</th>
                <th className="px-5 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {visible.map((user) => {
                const isSelf = user.id === currentUserId;
                return (
                  <tr key={user.id} className="transition hover:bg-zinc-50/70">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="font-medium text-zinc-900">
                          {user.email}
                        </span>
                        {isSelf && (
                          <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                            You
                          </span>
                        )}
                      </div>
                      {user.planSource && (
                        <p className="mt-0.5 text-xs text-zinc-400">
                          {user.planSource}
                        </p>
                      )}
                    </td>
                    <td className="px-5 py-3.5">
                      <RoleBadge role={user.role} />
                    </td>
                    <td className="px-5 py-3.5 text-zinc-600">
                      {user.plan ? planLabel(user.plan) : "—"}
                    </td>
                    <td className="px-5 py-3.5 text-zinc-600">
                      {user.bots}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-zinc-600">
                      {formatDate(user.createdAt)}
                    </td>
                    <td className="whitespace-nowrap px-5 py-3.5 text-zinc-600">
                      {formatDate(user.lastLoginAt)}
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setDialog({ mode: "edit", user })}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50"
                        >
                          <IconPencil />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDialog({ mode: "delete", user })}
                          disabled={isSelf}
                          title={
                            isSelf
                              ? "You cannot delete your own account."
                              : `Delete ${user.email}`
                          }
                          className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:border-zinc-200 disabled:text-zinc-300"
                        >
                          <IconTrash />
                          Delete
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {visible.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="px-5 py-12 text-center text-sm text-zinc-500"
                  >
                    {users.length === 0
                      ? "No users yet."
                      : "No users match this search or filter."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="border-t border-zinc-200 px-5 py-3 text-xs text-zinc-500">
          Showing {visible.length} of {users.length} account
          {users.length === 1 ? "" : "s"}
        </div>
      </section>

      {dialog?.mode === "create" && (
        <UserFormDialog
          key="create"
          mode="create"
          currentUserId={currentUserId}
          onClose={() => setDialog(null)}
          onSaved={handleSaved}
        />
      )}
      {dialog?.mode === "edit" && (
        <UserFormDialog
          key={`edit-${dialog.user.id}`}
          mode="edit"
          user={dialog.user}
          currentUserId={currentUserId}
          onClose={() => setDialog(null)}
          onSaved={handleSaved}
        />
      )}
      {dialog?.mode === "delete" && (
        <DeleteUserDialog
          key={`delete-${dialog.user.id}`}
          user={dialog.user}
          onClose={() => setDialog(null)}
          onDeleted={handleDeleted}
        />
      )}
    </>
  );
}

function UserFormDialog({
  mode,
  user,
  currentUserId,
  onClose,
  onSaved,
}: {
  mode: "create" | "edit";
  user?: AdminUserRow;
  currentUserId: string;
  onClose: () => void;
  onSaved: (user: AdminUserRow) => void;
}) {
  const isEdit = mode === "edit";
  const isSelf = user?.id === currentUserId;

  const [email, setEmail] = useState(user?.email ?? "");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<SessionRole>(user?.role ?? "agency");
  const [plan, setPlan] = useState(user?.plan ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    const payload: Record<string, unknown> = {
      email,
      role,
      plan,
    };
    if (!isSelf) payload.password = password;

    setSaving(true);
    try {
      const response = await fetch(
        isEdit ? `/api/users/${user?.id}` : "/api/users",
        {
          method: isEdit ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        user?: AdminUserRow;
      };

      if (!response.ok) {
        setError(data.error || "Could not save this user.");
        return;
      }

      if (data.user) {
        onSaved(data.user);
        toastSuccess(isEdit ? "User updated successfully." : "User created successfully.");
      }
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormDialog
      dialogId="user-dialog-title"
      title={isEdit ? "Edit user" : "New user"}
      subtitle={
        isEdit
          ? user?.email
          : "Create an account with a role and optional plan."
      }
      onClose={onClose}
      onSubmit={submit}
      error={error}
      saving={saving}
      submitLabel={isEdit ? "Save changes" : "Create user"}
      submitIcon={isEdit ? <IconCheck /> : <IconUserPlus />}
    >
          <label className="block">
            <span className={labelClass}>Email</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="off"
              required
              className={inputClass}
            />
          </label>

          {isSelf ? (
            <p className="rounded-lg bg-zinc-50 px-3.5 py-3 text-sm text-zinc-500 ring-1 ring-zinc-200">
              Change your own password from the Change password page.
            </p>
          ) : (
            <label className="block">
              <span className={labelClass}>
                {isEdit ? "New password" : "Password"}
              </span>
              <input
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="new-password"
                required={!isEdit}
                minLength={8}
                placeholder={isEdit ? "Leave blank to keep current" : "At least 8 characters"}
                className={inputClass}
              />
            </label>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className={labelClass}>Role</span>
              <select
                value={role}
                onChange={(event) =>
                  setRole(event.target.value as SessionRole)
                }
                disabled={isSelf}
                className={`${inputClass} disabled:cursor-not-allowed disabled:bg-zinc-50 disabled:text-zinc-400`}
              >
                <option value="agency">Agency</option>
                <option value="admin">Admin</option>
              </select>
              {isSelf && (
                <span className="mt-1 block text-xs text-zinc-400">
                  You cannot change your own role.
                </span>
              )}
            </label>

            <label className="block">
              <span className={labelClass}>Plan</span>
              <select
                value={plan}
                onChange={(event) => setPlan(event.target.value)}
                className={inputClass}
              >
                <option value="">No plan</option>
                <option value="plan1">plan1</option>
                <option value="plan2">plan2</option>
                <option value="plan3">plan3</option>
              </select>
            </label>
          </div>
    </FormDialog>
  );
}

function DeleteUserDialog({
  user,
  onClose,
  onDeleted,
}: {
  user: AdminUserRow;
  onClose: () => void;
  onDeleted: (id: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const cascades: string[] = [];
  if (user.bots > 0) {
    cascades.push(
      `${user.bots} bot${user.bots === 1 ? "" : "s"} with their chats and leads`,
    );
  }

  async function confirmDelete() {
    setDeleting(true);
    setError(null);
    try {
      const response = await fetch(`/api/users/${user.id}`, {
        method: "DELETE",
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!response.ok) {
        setError(data.error || "Could not delete this user.");
        return;
      }

      onDeleted(user.id);
      toastSuccess("User deleted successfully.");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <Modal onClose={onClose} labelledBy="delete-dialog-title" widthClass="max-w-md">
        <div className="px-5 py-5">
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600 ring-1 ring-red-100">
            <IconWarning />
          </span>
          <h2
            id="delete-dialog-title"
            className="mt-4 text-base font-semibold text-zinc-900"
          >
            Delete this user?
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
            <span className="font-medium text-zinc-900">{user.email}</span> will
            be permanently removed. They will be signed out immediately and can
            no longer sign in.
          </p>

          {cascades.length > 0 && (
            <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">
              This also deletes {cascades.join(" and ")}. This cannot be undone.
            </p>
          )}

          {error && (
            <div
              role="alert"
              className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700"
            >
              {error}
            </div>
          )}

          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-50"
            >
              <IconX />
              Cancel
            </button>
            <button
              type="button"
              onClick={confirmDelete}
              disabled={deleting}
              className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-70"
            >
              <IconTrash />
              {deleting ? "Deleting…" : "Delete user"}
            </button>
          </div>
        </div>
    </Modal>
  );
}
