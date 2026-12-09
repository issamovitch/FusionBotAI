import { NextResponse } from "next/server";

import { apiUser } from "@/lib/auth-guard";

export async function GET() {
  const { user, error } = await apiUser();
  if (error) return error;

  return NextResponse.json({
    user: {
      id: user.id,
      email: user.email,
      role: user.role,
      plan: user.plan,
    },
  });
}
