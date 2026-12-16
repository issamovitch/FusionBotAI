import type { Metadata } from "next";

import { PayResult } from "@/components/pay-result";

export const metadata: Metadata = { title: "Payment received" };

export default function PaySuccessPage() {
  return <PayResult kind="success" />;
}
