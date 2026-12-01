"use client"

import { toast } from "sonner"

import type { ActionResult } from "@/app/(app)/orders/actions"

/** Shows a server action's outcome as a toast, listing per-order problems underneath. */
export function showResult(result: ActionResult) {
  const details = result.details?.length ? result.details : undefined
  const description = details
    ? details.slice(0, 8).join("\n") + (details.length > 8 ? `\n…and ${details.length - 8} more` : "")
    : undefined
  const options = { description, duration: details ? 20000 : 8000, style: { whiteSpace: "pre-line" as const } }
  if (result.ok) toast.success(result.message, options)
  else if (details && result.message.startsWith("Sent")) toast.warning(result.message, options)
  else toast.error(result.message, options)
}
