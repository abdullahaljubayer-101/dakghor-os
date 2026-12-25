import "server-only"

import { getShopifyCredentials, getSteadfastCredentials } from "@/lib/dal"
import { getAccessToken } from "@/lib/integrations/shopify"
import { syncPayouts } from "@/lib/payouts"

import { jobContext, recordRun } from "./context"

/** Picks up new Steadfast payouts every few hours. The database puts each paid one in the cash book. */
export async function runPayoutCheck(): Promise<{ ok: boolean; message: string }> {
  const ctx = await jobContext()
  const [steadfast, shopify] = await Promise.all([getSteadfastCredentials(ctx), getShopifyCredentials(ctx)])
  if (!steadfast || !shopify) return { ok: true, message: "Steadfast or Shopify is not connected." }
  try {
    let token: Promise<string> | null = null
    const { newPayouts, paidOrders, problems } = await syncPayouts(
      ctx,
      steadfast,
      shopify,
      () => (token ??= getAccessToken(shopify)),
      { completeOnly: true },
    )
    const ok = problems.length === 0
    const message =
      `${newPayouts} new payout${newPayouts === 1 ? "" : "s"}, ${paidOrders.length} order${paidOrders.length === 1 ? "" : "s"} marked Paid (COD).` +
      (ok ? "" : ` ${problems.slice(0, 5).join(" ")}`)
    // Most checks find nothing; only the others are worth a line.
    if (newPayouts || paidOrders.length || !ok) await recordRun(ctx, { job: "payouts", ok, message })
    return { ok, message }
  } catch (e) {
    console.error("[payout check]", e)
    const message = e instanceof Error ? e.message : ((e as { message?: string })?.message ?? "Unknown error")
    await recordRun(ctx, { job: "payouts", ok: false, message })
    return { ok: false, message }
  }
}
