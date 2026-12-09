import Link from "next/link";

import { ChatWidgetPreview } from "@/components/landing/chat-widget-preview";
import { DashboardPreview } from "@/components/landing/dashboard-preview";
import { IconLogIn } from "@/components/ui/icons";
import { Logo } from "@/components/logo";

function CheckIcon({ className = "" }: { className?: string }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="m5 12.5 4.2 4.2L19 7"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

const METRICS = [
  { value: "24/7", label: "Always-on answers" },
  { value: "<2 min", label: "From URL to live bot" },
  { value: "1 line", label: "To embed the widget" },
  { value: "Instant", label: "Lead alerts by email" },
];

const STEPS = [
  {
    title: "Point it at your website",
    body: "Paste your URL. FusionBot reads up to 30 pages, extracts the useful text and turns it into searchable knowledge for the bot.",
    icon: (
      <>
        <circle cx="12" cy="12" r="8.5" stroke="currentColor" strokeWidth="1.7" />
        <path
          d="M3.5 12h17M12 3.5c2.5 2.4 3.7 5.4 3.7 8.5S14.5 18.1 12 20.5M12 3.5C9.5 5.9 8.3 8.9 8.3 12s1.2 6.1 3.7 8.5"
          stroke="currentColor"
          strokeWidth="1.4"
        />
      </>
    ),
  },
  {
    title: "Make it yours",
    body: "Set the bot name, welcome message, color and avatar, then copy one script tag onto the business website. No rebuild, no framework.",
    icon: (
      <>
        <path
          d="M8.5 8 4.5 12l4 4M15.5 8l4 4-4 4"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    ),
  },
  {
    title: "Answer and convert",
    body: "The bot answers from your business facts, asks for a name and email or phone when there is buying intent, and emails you the lead instantly.",
    icon: (
      <>
        <path
          d="M4 6.5h16v11H4v-11Z"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <path
          d="m4.5 7 7.5 6 7.5-6"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    ),
  },
];

const FEATURES = [
  {
    title: "Answers from your own website",
    body: "Services, hours, FAQs and pricing become the bot's knowledge. Replies stay grounded in your business instead of generic guesses.",
    icon: (
      <>
        <rect
          x="4"
          y="5"
          width="16"
          height="13"
          rx="2.5"
          stroke="currentColor"
          strokeWidth="1.7"
        />
        <path
          d="M4 9h16M8 13h5M8 16h3"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
      </>
    ),
  },
  {
    title: "Captures leads automatically",
    body: "When a visitor shows intent, the bot asks for a name and email or phone, saves the lead and alerts the business immediately.",
    icon: (
      <>
        <circle
          cx="9"
          cy="8"
          r="3.2"
          stroke="currentColor"
          strokeWidth="1.7"
        />
        <path
          d="M3.5 19c.6-3.2 2.7-5 5.5-5s4.9 1.8 5.5 5"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <path
          d="M16 6.5h4.5v9H16v-9Z"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <path
          d="m16.4 7 1.8 1.6L20 7"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </>
    ),
  },
  {
    title: "One-line website widget",
    body: "A single vanilla JavaScript file adds the chat bubble to any site. Colors, avatar and welcome message come from the bot settings.",
    icon: (
      <>
        <path
          d="M8.5 8 4.5 12l4 4M15.5 8l4 4-4 4"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    ),
  },
  {
    title: "Shareable demo links",
    body: "Send a prospect a live demo of their bot before they buy. Demo pages expire automatically after seven days.",
    icon: (
      <>
        <path
          d="M9.5 14.5 14.5 9.5"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
        />
        <path
          d="M7.2 17.3 5.8 18.7a3.5 3.5 0 0 1-5-5l2.9-2.9a3.5 3.5 0 0 1 5 0"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <path
          d="M16.8 6.7l1.4-1.4a3.5 3.5 0 0 1 5 5l-2.9 2.9a3.5 3.5 0 0 1-5 0"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        />
      </>
    ),
  },
  {
    title: "Built for agencies",
    body: "Manage every client bot, conversation and lead from one dashboard.",
    icon: (
      <>
        <rect
          x="4"
          y="4"
          width="7"
          height="7"
          rx="1.5"
          stroke="currentColor"
          strokeWidth="1.7"
        />
        <rect
          x="13"
          y="4"
          width="7"
          height="7"
          rx="1.5"
          stroke="currentColor"
          strokeWidth="1.7"
        />
        <rect
          x="4"
          y="13"
          width="7"
          height="7"
          rx="1.5"
          stroke="currentColor"
          strokeWidth="1.7"
        />
        <rect
          x="13"
          y="13"
          width="7"
          height="7"
          rx="1.5"
          stroke="currentColor"
          strokeWidth="1.7"
        />
      </>
    ),
  },
  {
    title: "Plans that enforce themselves",
    body: "Bot limits and monthly reply caps are checked server-side. Agencies can connect their own encrypted OpenAI-compatible key.",
    icon: (
      <>
        <path
          d="M12 3.5 19 6v5.5c0 4.4-2.8 7.6-7 9-4.2-1.4-7-4.6-7-9V6l7-2.5Z"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinejoin="round"
        />
        <path
          d="m8.8 12 2.2 2.2 4.4-4.4"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </>
    ),
  },
];

const AGENCY_POINTS = [
  {
    title: "Bots from any URL",
    body: "Generate a bot from a website URL, then copy the embed code or demo link.",
  },
  {
    title: "Chats and leads",
    body: "See every conversation and lead across clients, scoped to the account that owns it.",
  },
  {
    title: "Usage and plans",
    body: "Track monthly AI replies and bot counts. Limits are enforced automatically, server-side.",
  },
];

const FAQS = [
  {
    question: "How does the chatbot learn about my business?",
    answer:
      "It reads up to 30 pages from your website, extracts the useful text and stores it as searchable knowledge. Every answer is built from those business facts, so the bot talks about your services, not generic filler.",
  },
  {
    question: "Will it invent prices or opening hours?",
    answer:
      "The bot is instructed to answer only from your site content and to offer the contact form when it does not know something. You can also add a custom system prompt for each bot to set extra rules.",
  },
  {
    question: "Do I need to change my website?",
    answer:
      "No. Paste one script tag before the closing body tag and the widget appears. It is a single vanilla JavaScript file, works on mobile and inherits each bot's colors, avatar and welcome message.",
  },
  {
    question: "Can we use our own OpenAI-compatible key?",
    answer:
      "Yes. Agencies can save their own key, encrypted at rest. When a key is set, replies use it and do not count against the hosted monthly reply limit.",
  },
  {
    question: "What happens when a plan limit is reached?",
    answer:
      "The bot switches to a polite fallback message and shows the contact form, so the visitor can still leave their details and you still capture the lead.",
  },
  {
    question: "Can my clients log in themselves?",
    answer:
      "Yes. Each business gets a read-only login that only shows its own bots, chats and leads. Agency owners and admins see the wider account.",
  },
];

export default function Home() {
  return (
    <div className="flex flex-1 flex-col bg-white">
      <header className="sticky top-0 z-30 border-b border-zinc-200/70 bg-white/85 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
          <Link href="/" aria-label="FusionBot AI home">
            <Logo />
          </Link>

          <nav className="hidden items-center gap-0.5 md:flex lg:gap-1">
            {[
              ["How it works", "#how-it-works"],
              ["Features", "#features"],
              ["For agencies", "#for-agencies"],
              ["FAQs", "#faqs"],
            ].map(([label, href]) => (
              <a
                key={href}
                href={href}
                className="whitespace-nowrap rounded-lg px-2 py-2 text-[13px] font-medium text-zinc-600 transition hover:bg-zinc-100 hover:text-zinc-900 lg:px-3 lg:text-sm"
              >
                {label}
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <Link
              href="/forgot-password"
              className="hidden whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium text-zinc-600 transition hover:text-zinc-900 lg:block"
            >
              Forgot password?
            </Link>
            <Link
              href="/login"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
            >
              <IconLogIn />
              Sign in
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div className="pointer-events-none absolute left-1/2 top-0 h-[32rem] w-[58rem] -translate-x-1/2 rounded-full bg-brand-100/70 blur-3xl" />
          <div className="pointer-events-none absolute -right-40 top-40 h-80 w-80 rounded-full bg-violet-200/40 blur-3xl" />

          <div className="relative mx-auto max-w-6xl px-5 pb-20 pt-14 text-center sm:px-8 sm:pt-20">
            <div className="mx-auto max-w-3xl">
              <span className="inline-flex items-center gap-2 rounded-full border border-brand-200 bg-white/80 px-3.5 py-1.5 text-xs font-semibold text-brand-700 shadow-sm">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                Built for local businesses &amp; agencies
              </span>

              <h1 className="mt-6 text-4xl font-semibold leading-[1.08] tracking-tight text-zinc-900 sm:text-6xl">
                Your website should be
                <br className="hidden sm:block" />{" "}
                <span className="bg-gradient-to-r from-brand-600 to-violet-500 bg-clip-text text-transparent">
                  answering customers.
                </span>
              </h1>

              <p className="mx-auto mt-6 max-w-2xl text-base leading-relaxed text-zinc-600 sm:text-lg">
                FusionBot AI turns any business website into a chatbot that
                knows your services, answers instantly and captures every lead
                — so no visitor leaves with an unanswered question.
              </p>

              <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Link
                  href="/dashboard"
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-600 px-6 py-3 text-[15px] font-semibold text-white shadow-lg shadow-brand-600/20 transition hover:bg-brand-700 sm:w-auto"
                >
                  Go to dashboard
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M5 12h14m-6-6 6 6-6 6"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </Link>
                <a
                  href="#how-it-works"
                  className="inline-flex w-full items-center justify-center rounded-xl border border-zinc-300 bg-white px-6 py-3 text-[15px] font-semibold text-zinc-700 transition hover:bg-zinc-50 sm:w-auto"
                >
                  See how it works
                </a>
              </div>

              <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2 text-xs text-zinc-500">
                {[
                  "No code changes",
                  "Works with your existing site",
                  "Leads emailed instantly",
                ].map((item) => (
                  <span key={item} className="inline-flex items-center gap-1.5">
                    <CheckIcon className="text-emerald-600" />
                    {item}
                  </span>
                ))}
              </div>
            </div>

            <ChatWidgetPreview />
          </div>
        </section>

        {/* Value metrics */}
        <section className="border-y border-zinc-200 bg-white">
          <div className="mx-auto grid max-w-5xl grid-cols-2 gap-y-8 px-5 py-9 sm:grid-cols-4 sm:px-8">
            {METRICS.map((metric, index) => (
              <div
                key={metric.label}
                className={`px-4 text-center ${
                  index > 0 ? "sm:border-l sm:border-zinc-200" : ""
                }`}
              >
                <p className="text-2xl font-semibold tracking-tight text-zinc-900 sm:text-[28px]">
                  {metric.value}
                </p>
                <p className="mt-1 text-xs text-zinc-500">{metric.label}</p>
              </div>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section
          id="how-it-works"
          className="scroll-mt-24 border-b border-zinc-100 bg-zinc-50/70 py-20"
        >
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">
                How it works
              </p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-zinc-900 sm:text-4xl">
                Set up once. Sell around the clock.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-zinc-600">
                No developers, no wiring diagrams. Three steps take a business
                from an ordinary website to a chatbot that answers, qualifies
                and follows up.
              </p>
            </div>

            <div className="relative mt-12 grid gap-5 md:grid-cols-3">
              <div
                aria-hidden
                className="absolute left-[16%] right-[16%] top-8 hidden h-px bg-gradient-to-r from-brand-200 via-brand-300 to-brand-200 md:block"
              />
              {STEPS.map((step, index) => (
                <div
                  key={step.title}
                  className="relative rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md"
                >
                  <div className="flex items-center justify-between">
                    <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-600 text-white shadow-lg shadow-brand-600/20">
                      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        {step.icon}
                      </svg>
                    </span>
                    <span className="rounded-full bg-zinc-100 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                      Step 0{index + 1}
                    </span>
                  </div>
                  <h3 className="mt-5 text-lg font-semibold text-zinc-900">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-600">
                    {step.body}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Features */}
        <section id="features" className="scroll-mt-24 py-20">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
              <div className="max-w-2xl">
                <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">
                  Everything included
                </p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight text-zinc-900 sm:text-4xl">
                  A sales assistant that never clocks off.
                </h2>
                <p className="mt-4 text-base leading-relaxed text-zinc-600">
                  Answering questions is only half the job. FusionBot also
                  captures the lead, tells the business and gives agencies the
                  controls they need.
                </p>
              </div>
              <Link
                href="/login"
                className="inline-flex w-fit items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-50"
              >
                Open the dashboard
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M5 12h14m-6-6 6 6-6 6"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </Link>
            </div>

            <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => (
                <div
                  key={feature.title}
                  className="group rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-600 ring-1 ring-brand-100 transition group-hover:bg-brand-600 group-hover:text-white">
                    <svg width="21" height="21" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                      {feature.icon}
                    </svg>
                  </span>
                  <h3 className="mt-4 text-base font-semibold text-zinc-900">
                    {feature.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-zinc-600">
                    {feature.body}
                  </p>
                </div>
              ))}
            </div>

            <div className="mt-8 rounded-2xl border border-dashed border-zinc-300 bg-zinc-50/70 px-5 py-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-zinc-600">
                  <span className="font-semibold text-zinc-800">
                    Coming next:
                  </span>{" "}
                  PDF knowledge, CRM webhooks, appointment booking, follow-up
                  sequences, team seats, white label and multiple languages.
                </p>
                <span className="w-fit shrink-0 rounded-full bg-white px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-500 ring-1 ring-zinc-200">
                  Roadmap
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* For agencies */}
        <section
          id="for-agencies"
          className="scroll-mt-24 border-y border-zinc-100 bg-zinc-50/70 py-20"
        >
          <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 sm:px-8 lg:grid-cols-[0.95fr_1.05fr]">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">
                For agencies
              </p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-zinc-900 sm:text-4xl">
                Every client account, one clean dashboard.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-zinc-600">
                Onboard a local business in minutes, hand the owner a read-only
                login, and keep every conversation and lead in one place. Plan
                limits are enforced for you.
              </p>

              <ul className="mt-7 space-y-4">
                {AGENCY_POINTS.map((point) => (
                  <li key={point.title} className="flex gap-3">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                      <CheckIcon />
                    </span>
                    <div>
                      <p className="text-sm font-semibold text-zinc-900">
                        {point.title}
                      </p>
                      <p className="mt-0.5 text-sm leading-relaxed text-zinc-600">
                        {point.body}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>

              <div className="mt-7 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Link
                  href="/login"
                  className="inline-flex items-center justify-center gap-2 rounded-lg bg-brand-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
                >
                  Sign in to your dashboard
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M5 12h14m-6-6 6 6-6 6"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </Link>
                <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M12 3.5 19 6v5.5c0 4.4-2.8 7.6-7 9-4.2-1.4-7-4.6-7-9V6l7-2.5Z"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinejoin="round"
                    />
                  </svg>
                  Business owners only see their own data.
                </span>
              </div>
            </div>

            <DashboardPreview />
          </div>
        </section>

        {/* FAQ */}
        <section id="faqs" className="scroll-mt-24 py-20">
          <div className="mx-auto max-w-6xl px-5 sm:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-brand-600">
                Questions
              </p>
              <h2 className="mt-3 text-3xl font-semibold tracking-tight text-zinc-900 sm:text-4xl">
                The things buyers ask first.
              </h2>
              <p className="mt-4 text-base leading-relaxed text-zinc-600">
                Straight answers about how the bot learns, what happens at the
                limits and who can see what.
              </p>
            </div>

            <div className="mx-auto mt-10 max-w-3xl divide-y divide-zinc-200 overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
              {FAQS.map((faq, index) => (
                <details key={faq.question} className="group" open={index === 0}>
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-left transition hover:bg-zinc-50/70 [&::-webkit-details-marker]:hidden">
                    <span className="text-sm font-medium text-zinc-900 sm:text-[15px]">
                      {faq.question}
                    </span>
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-zinc-200 text-zinc-500 transition group-open:rotate-45 group-open:border-brand-200 group-open:bg-brand-50 group-open:text-brand-600">
                      <svg width="11" height="11" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path
                          d="M12 5v14M5 12h14"
                          stroke="currentColor"
                          strokeWidth="2.2"
                          strokeLinecap="round"
                        />
                      </svg>
                    </span>
                  </summary>
                  <p className="px-5 pb-5 pr-12 text-sm leading-relaxed text-zinc-600">
                    {faq.answer}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Final CTA */}
        <section className="relative overflow-hidden bg-slate-950">
          <div className="auth-grid absolute inset-0 opacity-40" />
          <div className="pointer-events-none absolute -left-24 top-0 h-80 w-80 rounded-full bg-brand-600/30 blur-3xl" />
          <div className="pointer-events-none absolute -right-24 bottom-0 h-80 w-80 rounded-full bg-violet-500/20 blur-3xl" />

          <div className="relative mx-auto max-w-4xl px-5 py-20 text-center sm:px-8">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-semibold text-white/80">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Your next customer is already on your site
            </span>
            <h2 className="mt-5 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
              Give them an answer before they leave.
            </h2>
            <p className="mx-auto mt-4 max-w-xl text-base leading-relaxed text-slate-300">
              Set up a bot for a local business, embed it in one line and let it
              answer, qualify and collect leads while you get on with the work.
            </p>
            <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
              <Link
                href="/dashboard"
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-white px-6 py-3 text-[15px] font-semibold text-slate-900 shadow-lg transition hover:bg-zinc-100 sm:w-auto"
              >
                Go to dashboard
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path
                    d="M5 12h14m-6-6 6 6-6 6"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </Link>
              <a
                href="#features"
                className="inline-flex w-full items-center justify-center rounded-xl border border-white/20 bg-white/5 px-6 py-3 text-[15px] font-semibold text-white transition hover:bg-white/10 sm:w-auto"
              >
                Explore features
              </a>
            </div>
            <p className="mt-6 text-xs text-slate-500">
              Plans managed through JVZoo · Agencies can use their own API key.
            </p>
          </div>
        </section>
      </main>

      <footer className="border-t border-zinc-200 bg-white">
        <div className="mx-auto grid w-full max-w-6xl gap-10 px-5 py-12 sm:px-8 md:grid-cols-[1.6fr_1fr_1fr]">
          <div>
            <Logo />
            <p className="mt-3 max-w-xs text-sm leading-relaxed text-zinc-500">
              AI chatbots for local businesses. Turn your website into a 24/7
              sales assistant that answers, qualifies and captures leads.
            </p>
            <p className="mt-4 text-xs text-zinc-400">
              Built for agencies and the businesses they serve.
            </p>
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Product
            </p>
            <ul className="mt-3 space-y-2 text-sm">
              {[
                ["How it works", "#how-it-works"],
                ["Features", "#features"],
                ["For agencies", "#for-agencies"],
                ["FAQs", "#faqs"],
              ].map(([label, href]) => (
                <li key={href}>
                  <a
                    href={href}
                    className="text-zinc-600 transition hover:text-brand-600"
                  >
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Account
            </p>
            <ul className="mt-3 space-y-2 text-sm">
              <li>
                <Link
                  href="/login"
                  className="text-zinc-600 transition hover:text-brand-600"
                >
                  Sign in
                </Link>
              </li>
              <li>
                <Link
                  href="/dashboard"
                  className="text-zinc-600 transition hover:text-brand-600"
                >
                  Dashboard
                </Link>
              </li>
              <li>
                <Link
                  href="/forgot-password"
                  className="text-zinc-600 transition hover:text-brand-600"
                >
                  Reset password
                </Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="border-t border-zinc-100">
          <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-2 px-5 py-5 text-xs text-zinc-400 sm:flex-row sm:px-8">
            <p>
              © {new Date().getFullYear()} FusionBot AI. All rights reserved.
            </p>
            <p>Made for local businesses &amp; the agencies that serve them.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}
