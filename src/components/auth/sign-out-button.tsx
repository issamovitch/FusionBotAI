"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { IconLogOut } from "@/components/ui/icons";

export function SignOutButton({
  variant = "light",
  className = "",
}: {
  variant?: "light" | "dark";
  className?: string;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  async function signOut() {
    setLoading(true);
    try {
      await fetch("/api/auth/logout", { method: "POST" });
    } finally {
      router.replace("/login");
      router.refresh();
    }
  }

  const styles =
    variant === "dark"
      ? "border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10 hover:text-white"
      : "border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50";

  return (
    <button
      type="button"
      onClick={signOut}
      disabled={loading}
      className={`inline-flex items-center justify-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition disabled:opacity-60 ${styles} ${className}`}
    >
      <IconLogOut />
      {loading ? "Signing out…" : "Sign out"}
    </button>
  );
}
