export function ChatWidgetPreview() {
  return (
    <div className="relative mx-auto mt-14 w-full max-w-5xl">
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-x-10 -top-12 h-64 rounded-full bg-brand-200/50 blur-3xl"
      />

      <div className="relative rounded-2xl border border-zinc-200 bg-white p-1.5 shadow-2xl shadow-zinc-900/10 sm:p-2">
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
          {/* Browser chrome */}
          <div className="flex items-center gap-2 border-b border-zinc-200 bg-zinc-50/80 px-3 py-2 sm:px-4">
            <div className="flex gap-1.5">
              <span className="h-2 w-2 rounded-full bg-red-300" />
              <span className="h-2 w-2 rounded-full bg-amber-300" />
              <span className="h-2 w-2 rounded-full bg-emerald-300" />
            </div>
            <div className="mx-auto flex min-w-0 max-w-xs flex-1 items-center justify-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2 py-1 text-[10px] text-zinc-500 sm:w-56 sm:flex-none">
              <svg
                width="9"
                height="9"
                viewBox="0 0 24 24"
                fill="none"
                aria-hidden="true"
              >
                <rect
                  x="5"
                  y="10"
                  width="14"
                  height="10"
                  rx="2"
                  stroke="currentColor"
                  strokeWidth="2"
                />
                <path
                  d="M8.5 10V7.5a3.5 3.5 0 1 1 7 0V10"
                  stroke="currentColor"
                  strokeWidth="2"
                />
              </svg>
              <span className="truncate">riversidedental.com</span>
            </div>
            <span className="hidden w-12 sm:block" />
          </div>

          <div className="grid bg-zinc-100 lg:aspect-[16/10] lg:grid-cols-[1.2fr_0.82fr] lg:bg-transparent">
            {/* Sample business website */}
            <div className="hidden min-w-0 flex-col bg-white p-5 lg:flex xl:p-7">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-teal-600 text-[10px] font-bold text-white">
                    RD
                  </span>
                  <span className="text-xs font-semibold text-zinc-900">
                    Riverside Dental
                  </span>
                </div>
                <div className="flex items-center gap-3 text-[10px] text-zinc-500">
                  <span>Services</span>
                  <span>About</span>
                  <span>Contact</span>
                  <span className="rounded-md bg-teal-600 px-2 py-1 font-semibold text-white">
                    Book now
                  </span>
                </div>
              </div>

              <div className="mt-7 max-w-sm">
                <span className="inline-flex rounded-full bg-teal-50 px-2.5 py-1 text-[9px] font-semibold text-teal-700 ring-1 ring-teal-100">
                  Family dentistry in Austin
                </span>
                <h3 className="mt-3 text-2xl font-semibold leading-[1.1] tracking-tight text-zinc-900 xl:text-[28px]">
                  Dentistry that fits your life.
                </h3>
                <p className="mt-2.5 text-xs leading-relaxed text-zinc-500">
                  Gentle, modern care for the whole family — with same-day
                  emergency appointments and flexible scheduling.
                </p>
                <div className="mt-4 flex gap-2">
                  <span className="rounded-md bg-teal-600 px-3 py-1.5 text-[10px] font-semibold text-white">
                    Book a visit
                  </span>
                  <span className="rounded-md border border-zinc-200 px-3 py-1.5 text-[10px] font-medium text-zinc-600">
                    Our services
                  </span>
                </div>
              </div>

              <div className="mt-auto grid grid-cols-3 gap-2 pt-6">
                {[
                  {
                    title: "Cleanings",
                    body: "Routine checkups for the whole family.",
                    icon: (
                      <path
                        d="m5 12.5 4.2 4.2L19 7"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    ),
                  },
                  {
                    title: "Whitening",
                    body: "Brighter smiles in a single visit.",
                    icon: (
                      <path
                        d="M12 3v3m0 12v3M3 12h3m12 0h3M5.6 5.6l2.1 2.1m8.6 8.6 2.1 2.1m0-12.8-2.1 2.1m-8.6 8.6-2.1 2.1"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                      />
                    ),
                  },
                  {
                    title: "Emergency",
                    body: "Same-day slots, even on Saturdays.",
                    icon: (
                      <>
                        <circle
                          cx="12"
                          cy="12"
                          r="8"
                          stroke="currentColor"
                          strokeWidth="1.8"
                        />
                        <path
                          d="M12 7.5V12l3 2"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                        />
                      </>
                    ),
                  },
                ].map((item) => (
                  <div
                    key={item.title}
                    className="rounded-lg border border-zinc-200 bg-zinc-50/60 p-2.5"
                  >
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-teal-100 text-teal-700">
                      <svg
                        width="11"
                        height="11"
                        viewBox="0 0 24 24"
                        fill="none"
                        aria-hidden="true"
                      >
                        {item.icon}
                      </svg>
                    </span>
                    <p className="mt-2 text-[10px] font-semibold text-zinc-800">
                      {item.title}
                    </p>
                    <p className="mt-0.5 text-[9px] leading-snug text-zinc-500">
                      {item.body}
                    </p>
                  </div>
                ))}
              </div>

              <p className="mt-3 text-[9px] text-zinc-400">
                Sample business website — your design stays exactly as it is.
              </p>
            </div>

            {/* Chat widget */}
            <div className="flex bg-zinc-100 p-3 sm:p-5 lg:bg-zinc-50 lg:p-0">
              <div className="mx-auto flex min-h-[470px] w-full max-w-md flex-col rounded-2xl border border-zinc-200 bg-zinc-50 p-3 shadow-sm sm:min-h-[500px] sm:p-4 lg:mx-0 lg:min-h-0 lg:max-w-none lg:rounded-none lg:border-0 lg:border-l lg:border-zinc-200 lg:shadow-none">
                <div className="flex items-center gap-2.5 border-b border-zinc-200 pb-3">
                  <span className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[10px] font-bold text-white">
                    RD
                    <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-emerald-500" />
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-zinc-900">
                      Riverside Dental
                    </p>
                    <p className="text-[10px] text-zinc-500">
                      AI assistant · replies instantly
                    </p>
                  </div>
                  <span className="ml-auto flex items-center gap-1 rounded-full bg-white px-1.5 py-1 text-[9px] font-medium text-zinc-400 ring-1 ring-zinc-200">
                    <span className="h-1 w-1 rounded-full bg-zinc-300" />
                    <span className="h-1 w-1 rounded-full bg-zinc-300" />
                    <span className="h-1 w-1 rounded-full bg-zinc-300" />
                  </span>
                </div>

                <div className="flex-1 space-y-2.5 py-3">
                  <div className="max-w-[88%] rounded-xl rounded-tl-sm bg-white px-3 py-2 text-[11px] leading-relaxed text-zinc-700 shadow-sm ring-1 ring-zinc-200/70">
                    Hi! I&apos;m the Riverside Dental assistant. Ask me about
                    services, hours or booking.
                  </div>
                  <div className="ml-auto max-w-[88%] rounded-xl rounded-tr-sm bg-zinc-200/80 px-3 py-2 text-[11px] leading-relaxed text-zinc-800">
                    Do you take emergency appointments on Saturdays?
                  </div>
                  <div className="max-w-[90%] rounded-xl rounded-tl-sm bg-brand-600 px-3 py-2 text-[11px] leading-relaxed text-white shadow-sm">
                    Yes — we keep same-day emergency slots open every Saturday,
                    9am to 1pm. Would you like me to check the next available
                    time?
                  </div>
                  <div className="ml-auto max-w-[88%] rounded-xl rounded-tr-sm bg-zinc-200/80 px-3 py-2 text-[11px] leading-relaxed text-zinc-800">
                    That would be great. My name is Sam, sam@example.com.
                  </div>
                  <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-2 text-[10px] font-medium text-emerald-700">
                    <svg
                      width="13"
                      height="13"
                      viewBox="0 0 24 24"
                      fill="none"
                      aria-hidden="true"
                    >
                      <path
                        d="m5 12.5 4.2 4.2L19 7"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                    <span className="min-w-0 truncate">
                      Lead captured — Sam · sam@example.com
                    </span>
                    <span className="ml-auto hidden rounded bg-white px-1.5 py-0.5 text-[8px] font-semibold uppercase tracking-wide text-emerald-600 ring-1 ring-emerald-200 sm:block">
                      Emailed
                    </span>
                  </div>
                </div>

                <div className="mt-auto">
                  <div className="flex items-center gap-2 rounded-lg border border-zinc-200 bg-white px-2.5 py-2">
                    <span className="flex-1 text-[10px] text-zinc-400">
                      Type your message…
                    </span>
                    <span className="flex h-6 w-6 items-center justify-center rounded-md bg-brand-600 text-white">
                      <svg
                        width="11"
                        height="11"
                        viewBox="0 0 24 24"
                        fill="none"
                        aria-hidden="true"
                      >
                        <path
                          d="M4 12h15m-6-6 6 6-6 6"
                          stroke="currentColor"
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </span>
                  </div>
                  <p className="mt-2 text-center text-[9px] text-zinc-400">
                    Powered by{" "}
                    <span className="font-semibold text-zinc-500">
                      FusionBot AI
                    </span>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="mt-4 flex justify-center">
        <div className="flex max-w-full items-center gap-2 rounded-lg border border-zinc-200 bg-white px-3 py-2 shadow-sm">
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" />
          <code className="hidden min-w-0 max-w-full truncate font-mono text-[10px] text-zinc-600 sm:block">
            {
              '<script src="https://app.fusionbotai.com/widget.js" data-bot="PUBLIC_ID" async></script>'
            }
          </code>
          <span className="text-[10px] text-zinc-600 sm:hidden">
            One script tag — no code changes
          </span>
          <span className="shrink-0 rounded bg-zinc-100 px-1.5 py-0.5 text-[9px] font-medium text-zinc-500">
            1 line
          </span>
        </div>
      </div>
      <p className="mt-2 text-center text-[11px] text-zinc-400">
        Sample widget preview — your bot uses your own colors, avatar and
        welcome message.
      </p>
    </div>
  );
}
