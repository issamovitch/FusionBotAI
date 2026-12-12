import NextTopLoader from "nextjs-toploader";

import { Logo } from "@/components/logo";

const HIGHLIGHTS = [
  {
    title: "Answers from your website",
    body: "Every reply is grounded in your business's own pages — no made-up prices or hours.",
  },
  {
    title: "Turns chats into leads",
    body: "Captures names, emails and phone numbers, then emails you the moment they arrive.",
  },
  {
    title: "Built for agencies",
    body: "Manage every client business, bot and lead from one dashboard.",
  },
];

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-1 flex-col lg:flex-row">
      <NextTopLoader
        color="#4f46e5"
        height={3}
        showSpinner={false}
        shadow="0 0 10px #4f46e5,0 0 5px #4f46e5"
      />
      <aside className="relative hidden overflow-hidden bg-slate-950 p-12 text-white lg:flex lg:w-[46%] lg:flex-col lg:justify-between">
        <div className="auth-grid absolute inset-0 opacity-60" />
        <div className="pointer-events-none absolute -left-32 top-1/4 h-[28rem] w-[28rem] rounded-full bg-brand-600/30 blur-3xl" />
        <div className="pointer-events-none absolute -right-24 bottom-0 h-80 w-80 rounded-full bg-violet-500/20 blur-3xl" />

        <div className="relative">
          <Logo variant="light" />
        </div>

        <div className="relative max-w-md">
          <h2 className="text-4xl font-semibold leading-[1.15] tracking-tight">
            Turn your website into a{" "}
            <span className="text-brand-300">24/7 sales assistant.</span>
          </h2>
          <p className="mt-5 text-[15px] leading-relaxed text-slate-300">
            FusionBot AI answers visitor questions, qualifies leads and hands
            them to your inbox — while you get on with the work.
          </p>

          <ul className="mt-10 space-y-5">
            {HIGHLIGHTS.map((item) => (
              <li key={item.title} className="flex gap-3.5">
                <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-500/20 ring-1 ring-brand-400/30">
                  <svg
                    width="13"
                    height="13"
                    viewBox="0 0 24 24"
                    fill="none"
                    aria-hidden="true"
                    className="text-brand-300"
                  >
                    <path
                      d="m5 12.5 4.2 4.2L19 7"
                      stroke="currentColor"
                      strokeWidth="2.4"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <div>
                  <p className="text-sm font-semibold text-white">{item.title}</p>
                  <p className="mt-0.5 text-sm leading-relaxed text-slate-400">
                    {item.body}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-slate-500">
          © {new Date().getFullYear()} FusionBot AI. All rights reserved.
        </p>
      </aside>

      <main className="flex flex-1 items-center justify-center px-5 py-12 sm:px-8">
        <div className="fb-fade-up w-full max-w-md">
          <div className="mb-10 flex justify-center lg:hidden">
            <Logo />
          </div>
          {children}
          <p className="mt-10 text-center text-xs text-zinc-400">
            Protected by encrypted sessions and role-based access.
          </p>
        </div>
      </main>
    </div>
  );
}
