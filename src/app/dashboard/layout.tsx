import NextTopLoader from "nextjs-toploader";

import { DashboardShell } from "@/components/dashboard/dashboard-shell";
import { requireUser } from "@/lib/auth-guard";
import { countHandoffContacts } from "@/lib/handoff";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const user = await requireUser();
  const initialHandoffCount = await countHandoffContacts(user);

  return (
    <DashboardShell
      user={{
        email: user.email,
        role: user.role,
      }}
      initialHandoffCount={initialHandoffCount}
    >
      <NextTopLoader
        color="#4f46e5"
        height={6}
        showSpinner={false}
        shadow="0 0 10px #4f46e5,0 0 5px #4f46e5"
      />
      {children}
    </DashboardShell>
  );
}
