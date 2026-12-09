"use client";

import { toast } from "react-toastify";

/**
 * Success toast helper shared by every entity (users, chatbots, ...).
 * Call it right after a create/update/delete succeeds.
 */
export function toastSuccess(message: string) {
  toast.success(message);
}
