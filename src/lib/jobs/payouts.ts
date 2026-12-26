import "server-only"

import { errorMessage, syncOrders } from "@/lib/order-sync"

import { jobContext, recordRun } from "./context"

/** Sync Order Status by itself every few hours: what Steadfast delivered or returned, and its new payouts. */
export async function runOrderSync(): Promise<{ ok: boolean; message: string }> {
  const ctx = await jobContext()
  let result: { ok: boolean; message: string }
  try {
    const { ok, message, details = [] } = await syncOrders(ctx)
    result = { ok, message: [message, ...details.slice(0, 5)].join(" ") }
  } catch (e) {
    result = { ok: false, message: errorMessage(e) }
  }
  await recordRun(ctx, { job: "payouts", ...result })
  return result
}
