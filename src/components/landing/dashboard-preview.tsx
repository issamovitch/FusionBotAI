import { LogoMark } from "@/components/logo";

const LEADS = [
  {
    initials: "SC",
    name: "Sam Carter",
    business: "Riverside Dental",
    time: "2m ago",
    channel: "Widget",
  },
  {
    initials: "PS",
    name: "Priya Shah",
    business: "Bright Smiles",
    time: "18m ago",
    channel: "Chat",
  },
  {
    initials: "ML",
    name: "Marcus Lee",
    business: "City Plumbing",
    time: "1h ago",
    channel: "Widget",
  },
];

export function DashboardPreview() {
  return (
    <div className="relative">
      <div
        aria-hidden
        className="pointer-events-none absolute -inset-4 rounded-3xl bg-brand-200/30 blur-2xl"
      />

      <div className="relative rounded-2xl border border-zinc-200 bg-white p-1.5 shadow-xl shadow-zinc-900/10">
        <div className="overflow-hidden rounded-xl border border-zinc-200">
          <div className="flex items-center justify-between border-b border-zinc-200 bg-white px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <LogoMark size={22} />
              <span className="text-[11px] font-semibold text-zinc-800">
                Agency dashboard
              </span>
            </div>
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[9px] font-medium uppercase tracking-wide text-zinc-500">
              Sample
            </span>
          </div>

          <div className="space-y-3 bg-zinc-50 p-3.5 sm:p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-semibold text-zinc-900">
                  Good morning, Alex
                </p>
                <p className="text-[10px] text-zinc-500">
                  Here&apos;s what happened across your client accounts.
                </p>
              </div>
              <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[9px] font-semibold text-brand-700 ring-1 ring-brand-200">
                plan3
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {[
                { label: "Businesses", value: "6", note: "+1 this month" },
                { label: "Active bots", value: "11", note: "2 paused" },
                { label: "New leads", value: "148", note: "+23 this week" },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="rounded-lg border border-zinc-200 bg-white p-2.5"
                >
                  <p className="text-[9px] font-medium uppercase tracking-wide text-zinc-500">
                    {stat.label}
                  </p>
                  <p className="mt-1 text-lg font-semibold leading-none text-zinc-900">
                    {stat.value}
                  </p>
                  <p className="mt-1 text-[9px] text-emerald-600">{stat.note}</p>
                </div>
              ))}
            </div>

            <div className="rounded-lg border border-zinc-200 bg-white p-3">
              <div className="flex items-center justify-between text-[10px]">
                <span className="font-medium text-zinc-700">
                  AI replies this month
                </span>
                <span className="text-zinc-500">1,284 / 2,000</span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-100">
                <div className="h-full w-[64%] rounded-full bg-brand-600" />
              </div>
              <div className="mt-1.5 flex items-center justify-between text-[9px] text-zinc-400">
                <span>64% used</span>
                <span>Resets on the 1st</span>
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
              <div className="flex items-center justify-between border-b border-zinc-100 px-3 py-2">
                <span className="text-[10px] font-semibold text-zinc-700">
                  Recent leads
                </span>
                <span className="text-[9px] font-medium text-brand-600">
                  View all
                </span>
              </div>
              <div className="divide-y divide-zinc-100">
                {LEADS.map((lead) => (
                  <div
                    key={lead.name}
                    className="flex items-center gap-2.5 px-3 py-2"
                  >
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-50 text-[8px] font-bold text-brand-700 ring-1 ring-brand-100">
                      {lead.initials}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[10px] font-medium text-zinc-800">
                        {lead.name}
                      </p>
                      <p className="truncate text-[9px] text-zinc-500">
                        {lead.business}
                      </p>
                    </div>
                    <span className="hidden rounded bg-zinc-100 px-1.5 py-0.5 text-[8px] font-medium text-zinc-500 sm:block">
                      {lead.channel}
                    </span>
                    <span className="whitespace-nowrap text-[9px] text-zinc-400">
                      {lead.time}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <p className="mt-3 text-center text-[11px] text-zinc-400">
        Sample agency dashboard — businesses, bots, leads and usage in one place.
      </p>
    </div>
  );
}
