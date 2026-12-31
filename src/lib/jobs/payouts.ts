import "server-only"

import { sendOrderMessages } from "@/lib/notifications/order-messages"
import { catchUpSms } from "@/lib/notifications/sms"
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
  // On its own, so a problem at Steadfast doesn't keep customers waiting.
  try {
    const texted = await catchUpSms(ctx)
    if (texted) result.message += ` Sent ${texted} order SMS that ${texted === 1 ? "was" : "were"} missed.`
  } catch (e) {
    console.error("[sms] catch up", e)
    result.message += ` Missed order SMS could not be checked: ${errorMessage(e)}`
  }
  try {
    const told = await sendOrderMessages(ctx)
    if (told) result.message += ` Told ${told} customer${told === 1 ? "" : "s"} about their order.`
  } catch (e) {
    console.error("[order messages]", e)
    result.message += ` Order messages could not be sent: ${errorMessage(e)}`
  }
  await recordRun(ctx, { job: "payouts", ...result })
  return result
}
