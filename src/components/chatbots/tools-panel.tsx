"use client";

import { useState } from "react";

import { AllowedDomainsTool } from "@/components/chatbots/tools/allowed-domains-tool";
import { BusinessHoursTool } from "@/components/chatbots/tools/business-hours-tool";
import { ExportTool } from "@/components/chatbots/tools/export-tool";
import { LogsTool } from "@/components/chatbots/tools/logs-tool";
import { MagicLinksTool } from "@/components/chatbots/tools/magic-links-tool";
import { MenuTool } from "@/components/chatbots/tools/menu-tool";
import { ProactiveGreetingTool } from "@/components/chatbots/tools/proactive-greeting-tool";
import { QrCodeTool } from "@/components/chatbots/tools/qr-code-tool";
import type { ChatbotRow } from "@/lib/chatbots";
import type { BusinessHoursConfig } from "@/lib/business-hours";
import type { BotMenuConfig } from "@/lib/menu-config";
import type { ProactiveGreetingConfig } from "@/lib/proactive-greeting";

const SECTIONS = [
  {
    id: "magic-links",
    label: "Magic Link",
    title: "Magic Link",
    description:
      "Preview this chatbot on any website. Generate a signed link that opens the site full-screen with your widget on top.",
  },
  {
    id: "qr-code",
    label: "QR Code",
    title: "QR Code",
    description:
      "Create a QR code that opens your chatbot. Download it as PNG or SVG for print.",
  },
  {
    id: "menu",
    label: "Chatbot Menu",
    title: "Chatbot Menu",
    description:
      "Choose what visitors see in the widget header menu. Custom items open a link or run a flow.",
  },
  {
    id: "allowed-domains",
    label: "Allowed Domains",
    title: "Allowed Domains",
    description:
      "Limit the websites where this chatbot's widget may run. The server checks these domains on every widget request.",
  },
  {
    id: "business-hours",
    label: "Business Hours",
    title: "Business Hours",
    description:
      "Set opening hours, holidays and an optional offline message. Flows can branch on {is_open}.",
  },
  {
    id: "proactive-greeting",
    label: "Proactive Greeting",
    title: "Proactive Greeting",
    description:
      "Show a short greeting bubble above the launcher after a delay, optionally only on matching pages.",
  },
  {
    id: "export",
    label: "Export",
    title: "Export",
    description:
      "Download this chatbot's contacts or conversations as CSV files generated on the server.",
  },
  {
    id: "logs",
    label: "Logs",
    title: "Logs",
    description:
      "Errors and warnings for this chatbot, written in plain language. The newest entries appear first.",
  },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

export function ToolsPanel({
  chatbot,
  onSaved,
}: {
  chatbot: ChatbotRow;
  onSaved?: (bot: ChatbotRow) => void;
}) {
  const [section, setSection] = useState<SectionId>("magic-links");
  const active = SECTIONS.find((entry) => entry.id === section) ?? SECTIONS[0];

  function handleMenuSaved(menu: BotMenuConfig) {
    onSaved?.({ ...chatbot, menu });
  }

  function handleDomainsSaved(allowedDomains: string[]) {
    onSaved?.({ ...chatbot, allowedDomains });
  }

  function handleBusinessHoursSaved(businessHours: BusinessHoursConfig) {
    onSaved?.({ ...chatbot, businessHours });
  }

  function handleGreetingSaved(proactiveGreeting: ProactiveGreetingConfig) {
    onSaved?.({ ...chatbot, proactiveGreeting });
  }

  return (
    <div className="space-y-4">
      <div
        role="tablist"
        aria-label="Tools sections"
        className="inline-flex flex-wrap gap-1 rounded-xl border border-zinc-200 bg-zinc-100/80 p-1"
      >
        {SECTIONS.map((entry) => {
          const selected = entry.id === section;
          return (
            <button
              key={entry.id}
              type="button"
              role="tab"
              id={`tools-tab-${entry.id}`}
              aria-selected={selected}
              aria-controls={`tools-panel-${entry.id}`}
              onClick={() => setSection(entry.id)}
              className={`rounded-lg px-3 py-1.5 text-sm font-semibold transition ${
                selected
                  ? "bg-white text-zinc-900 shadow-sm ring-1 ring-zinc-200"
                  : "text-zinc-500 hover:bg-white/60 hover:text-zinc-800"
              }`}
            >
              {entry.label}
            </button>
          );
        })}
      </div>

      <section
        role="tabpanel"
        id={`tools-panel-${active.id}`}
        aria-labelledby={`tools-tab-${active.id}`}
        className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5"
      >
        <div className="mb-4">
          <h2 className="text-base font-semibold tracking-tight text-zinc-900">
            {active.title}
          </h2>
          <p className="mt-0.5 text-sm leading-relaxed text-zinc-500">
            {active.description}
          </p>
        </div>

        {section === "magic-links" ? <MagicLinksTool botId={chatbot.id} /> : null}
        {section === "qr-code" ? (
          <QrCodeTool publicId={chatbot.publicId} botName={chatbot.name} />
        ) : null}
        {section === "menu" ? (
          <MenuTool
            botId={chatbot.id}
            initialMenu={chatbot.menu}
            onSaved={handleMenuSaved}
          />
        ) : null}
        {section === "allowed-domains" ? (
          <AllowedDomainsTool
            botId={chatbot.id}
            initialDomains={chatbot.allowedDomains}
            onSaved={handleDomainsSaved}
          />
        ) : null}
        {section === "business-hours" ? (
          <BusinessHoursTool
            botId={chatbot.id}
            initialConfig={chatbot.businessHours}
            onSaved={handleBusinessHoursSaved}
          />
        ) : null}
        {section === "proactive-greeting" ? (
          <ProactiveGreetingTool
            botId={chatbot.id}
            initialGreeting={chatbot.proactiveGreeting}
            onSaved={handleGreetingSaved}
          />
        ) : null}
        {section === "export" ? <ExportTool botId={chatbot.id} /> : null}
        {section === "logs" ? <LogsTool botId={chatbot.id} /> : null}
      </section>
    </div>
  );
}
