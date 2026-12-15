"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

import { SignOutButton } from "@/components/auth/sign-out-button";
import { Logo } from "@/components/logo";
import { ROLE_BADGES, ROLE_LABELS } from "@/lib/roles";
import type { SessionRole } from "@/lib/session-token";

/**
 * Single page width for every dashboard screen and the footer. Tailwind's
 * max-w-7xl (80rem / 1280px); change it here only.
 */
const PAGE_WIDTH = "mx-auto w-full max-w-7xl";

type ShellUser = {
  email: string;
  role: SessionRole;
};

type NavItem = {
  href: string;
  label: string;
  icon: ReactNode;
  exact?: boolean;
  badge?: number;
};

function initials(email: string): string {
  return email.slice(0, 2).toUpperCase();
}

/** Topbar title for the current dashboard path. */
function pageTitle(pathname: string): string {
  if (pathname === "/dashboard") return "Overview";
  if (pathname === "/dashboard/chatbots") return "Chatbots";
  if (pathname.startsWith("/dashboard/chatbots/")) return "Chatbot";
  if (pathname === "/dashboard/bots") return "Bots";
  if (pathname === "/dashboard/users") return "Users";
  if (pathname === "/dashboard/password") return "Change password";
  return "Dashboard";
}

function isActive(item: NavItem, pathname: string): boolean {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function Icon({
  children,
  size = 18,
}: {
  children: ReactNode;
  size?: number;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      {children}
    </svg>
  );
}

function IconGrid() {
  return (
    <Icon>
      <rect
        x="3.5"
        y="3.5"
        width="7"
        height="7"
        rx="1.6"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <rect
        x="13.5"
        y="3.5"
        width="7"
        height="7"
        rx="1.6"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <rect
        x="3.5"
        y="13.5"
        width="7"
        height="7"
        rx="1.6"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <rect
        x="13.5"
        y="13.5"
        width="7"
        height="7"
        rx="1.6"
        stroke="currentColor"
        strokeWidth="1.7"
      />
    </Icon>
  );
}

function IconChat() {
  return (
    <Icon>
      <path
        d="M4 5.5h16v11H9l-4 3v-3H4v-11Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="M8 9.5h8M8 12.5h5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
    </Icon>
  );
}

function IconStore() {
  return (
    <Icon>
      <path
        d="M4 9.5 5.6 4h12.8L20 9.5M4 9.5h16M4 9.5V20h16V9.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="M9.5 20v-5h5v5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
    </Icon>
  );
}

function IconShield() {
  return (
    <Icon>
      <path
        d="M12 3l7 3v5.2c0 4.5-2.9 7.7-7 9.8-4.1-2.1-7-5.3-7-9.8V6l7-3Z"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      />
      <path
        d="m9.2 11.8 2 2 3.6-3.8"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Icon>
  );
}

function IconLock() {
  return (
    <Icon>
      <rect
        x="4.5"
        y="10.5"
        width="15"
        height="10"
        rx="2.2"
        stroke="currentColor"
        strokeWidth="1.7"
      />
      <path
        d="M8 10.5V8a4 4 0 0 1 8 0v2.5"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M12 14.5v2"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </Icon>
  );
}

function IconMenu() {
  return (
    <Icon>
      <path
        d="M4 7h16M4 12h16M4 17h16"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </Icon>
  );
}

function IconClose() {
  return (
    <Icon>
      <path
        d="M6 6l12 12M18 6 6 18"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </Icon>
  );
}

function IconExternal() {
  return (
    <Icon size={13}>
      <path
        d="M14 4h6v6M20 4l-8.5 8.5"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M18 14v4.5A1.5 1.5 0 0 1 16.5 20h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </Icon>
  );
}

export function DashboardShell({
  user,
  children,
  initialHandoffCount = 0,
}: {
  user: ShellUser;
  children: ReactNode;
  initialHandoffCount?: number;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [handoffCount, setHandoffCount] = useState(initialHandoffCount);

  // Lock background scrolling while the drawer is open.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  // Keep the Chatbots handoff badge in sync with handoffs/hand-backs made in
  // other tabs or by visitors while this page stays open.
  useEffect(() => {
    let cancelled = false;

    async function refreshHandoffCount() {
      try {
        const response = await fetch("/api/handoff-count", {
          cache: "no-store",
        });
        if (!response.ok) return;
        const data = (await response.json().catch(() => ({}))) as {
          count?: number;
        };
        if (!cancelled && typeof data.count === "number") {
          setHandoffCount(data.count);
        }
      } catch {
        /* keep the last known count */
      }
    }

    const onHandoffChanged = () => {
      void refreshHandoffCount();
    };
    const onFocus = () => {
      void refreshHandoffCount();
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") {
        void refreshHandoffCount();
      }
    };

    void refreshHandoffCount();
    const timer = window.setInterval(refreshHandoffCount, 12_000);
    window.addEventListener("focus", onFocus);
    window.addEventListener("fusionbot:handoff-changed", onHandoffChanged);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(
        "fusionbot:handoff-changed",
        onHandoffChanged,
      );
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [pathname]);

  const workspace: NavItem[] = [
    { href: "/dashboard", label: "Overview", icon: <IconGrid />, exact: true },
    {
      href: "/dashboard/chatbots",
      label: "Chatbots",
      icon: <IconChat />,
      badge: handoffCount,
    },
    ...(user.role === "agency"
      ? [
          {
            href: "/dashboard/bots",
            label: "Bots",
            icon: <IconStore />,
          },
        ]
      : []),
    ...(user.role === "admin"
      ? [
          {
            href: "/dashboard/users",
            label: "Users",
            icon: <IconShield />,
          },
        ]
      : []),
  ];

  const sections: { label: string; items: NavItem[] }[] = [
    { label: "Workspace", items: workspace },
    {
      label: "Account",
      items: [
        {
          href: "/dashboard/password",
          label: "Change password",
          icon: <IconLock />,
        },
      ],
    },
  ];

  return (
    <div className="min-h-screen bg-zinc-100">
      {open && (
        <button
          type="button"
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-40 bg-zinc-950/50 backdrop-blur-sm lg:hidden"
        />
      )}

      <aside
        id="dashboard-sidebar"
        className={`fixed inset-y-0 left-0 z-50 flex w-64 flex-col bg-zinc-900 transition-transform duration-200 ease-out lg:translate-x-0 ${
          open ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-white/10 px-4">
          <Link
            href="/dashboard"
            onClick={() => setOpen(false)}
            className="rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400"
          >
            <Logo variant="light" size={28} />
          </Link>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close navigation"
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/10 hover:text-white lg:hidden"
          >
            <IconClose />
          </button>
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-5">
          {sections.map((section) => (
            <div key={section.label}>
              <p className="px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
                {section.label}
              </p>
              <ul className="mt-2 space-y-1">
                {section.items.map((item) => {
                  const active = isActive(item, pathname);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        onClick={() => setOpen(false)}
                        aria-current={active ? "page" : undefined}
                        className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition ${
                          active
                            ? "bg-brand-600 text-white shadow-sm"
                            : "text-zinc-400 hover:bg-white/5 hover:text-white"
                        }`}
                      >
                        {item.icon}
                        <span className="truncate">{item.label}</span>
                        {item.badge && item.badge > 0 ? (
                          <span
                            className="ml-auto inline-flex min-w-[20px] items-center justify-center rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white shadow-sm"
                            title={`${item.badge} contact${
                              item.badge === 1 ? "" : "s"
                            } in handoff mode`}
                            aria-label={`${item.badge} contact${
                              item.badge === 1 ? "" : "s"
                            } in handoff mode`}
                          >
                            {item.badge > 99 ? "99+" : item.badge}
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="border-t border-white/10 p-3">
          <div className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5">
            <span
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold uppercase ring-1 ${ROLE_BADGES[user.role]}`}
              title={user.email}
            >
              {initials(user.email)}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-white" title={user.email}>
                {user.email}
              </p>
              <p className="text-xs text-zinc-400">{ROLE_LABELS[user.role]}</p>
            </div>
          </div>
          <SignOutButton variant="dark" className="mt-2 w-full" />
        </div>
      </aside>

      <div className="flex min-h-screen min-w-0 flex-col lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 shrink-0 items-center gap-3 border-b border-zinc-200 bg-white/90 px-4 backdrop-blur sm:px-6 lg:px-8">
          <button
            type="button"
            onClick={() => setOpen(true)}
            aria-label="Open navigation"
            aria-controls="dashboard-sidebar"
            aria-expanded={open}
            className="rounded-lg border border-zinc-300 p-2 text-zinc-600 transition hover:bg-zinc-100 lg:hidden"
          >
            <IconMenu />
          </button>

          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-zinc-400">
              Dashboard
            </p>
            <p className="truncate text-sm font-semibold text-zinc-900">
              {pageTitle(pathname)}
            </p>
          </div>

          <Link
            href="/"
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50 sm:inline-flex"
          >
            View site
            <IconExternal />
          </Link>

          <span
            className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold uppercase ring-1 ${ROLE_BADGES[user.role]}`}
            title={`${user.email} · ${ROLE_LABELS[user.role]}`}
          >
            {initials(user.email)}
          </span>
        </header>

        <main className="flex-1 px-4 pt-6 pb-[100px] sm:px-6 lg:px-8 lg:pt-8">
          <div className={PAGE_WIDTH}>{children}</div>
        </main>

        <footer className="border-t border-zinc-200 px-4 py-4 text-xs text-zinc-500 sm:px-6 lg:px-8">
          <div
            className={`${PAGE_WIDTH} flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between`}
          >
            <span>FusionBot AI — AI chatbots for local businesses</span>
            <span className="text-zinc-400">
              Signed in as {ROLE_LABELS[user.role].toLowerCase()}
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
}
