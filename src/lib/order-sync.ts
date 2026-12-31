import "server-only"

import { getShopifyCredentials, getSteadfastCredentials, type BusinessContext, type ShopifyCredentials } from "@/lib/dal"
import type { OrderRow, OrderStatus } from "@/lib/database.types"
import { eachLimit } from "@/lib/each-limit"
import {
  cancelOrder,
  getAccessToken,
  markFulfilledAndDelivered,
  setFulfillmentStage,
  ShopifyError,
  type CancelResult,
} from "@/lib/integrations/shopify"
import { recordBkashRefund } from "@/lib/integrations/shopify-orders"
import { getBalance, getDeliveryStatus, SteadfastAuthError, SteadfastError } from "@/lib/integrations/steadfast"
import { cancelEvent, ownEmails } from "@/lib/notifications/order-messages"
import { refreshOrders } from "@/lib/order-refresh"
import { deliveryKept, formatTaka, isPaid, orderLabel, orderStatusFromSteadfast, wasSent } from "@/lib/orders"
import { sendOrderMoney } from "@/lib/order-money"
import { syncPayouts } from "@/lib/payouts"
import { recordOrderStock } from "@/lib/stock"

export interface SyncResult {
  ok: boolean
  message: string
  details?: string[]
}
const fail = (message: string, details?: string[]): SyncResult => ({ ok: false, message, details })

export function errorMessage(e: unknown): string {
  if (e instanceof ShopifyError || e instanceof SteadfastError) return e.message
  console.error(e)
  return "Something went wrong. Please try again."
}

/** One Shopify token per action, fetched only when an order actually needs a Shopify update. */
export function shopifySession(creds: ShopifyCredentials) {
  let token: Promise<string> | null = null
  return () => (token ??= getAccessToken(creds))
}

const SYNC_CONCURRENCY = 6
// Steadfast answers 401 for an order it doesn't know (e.g. a Pending order not sent yet), and 10 of those in
// 5 minutes lock the keys for an hour. Keep a rolling count across runs and stay under it.
const REJECTION_WINDOW_MS = 6 * 60 * 1000
const MAX_REJECTIONS_IN_WINDOW = 8
const MAX_REJECTIONS_PER_RUN = 5

/**
 * Applies the change to Shopify first; DakghorOS only changes if Shopify accepted it. `own` are the emails DakghorOS
 * sends itself, so Shopify doesn't send its own version of them.
 */
export async function pushToShopify(
  creds: ShopifyCredentials,
  token: () => Promise<string>,
  order: Pick<
    OrderRow,
    | "shopify_order_id"
    | "steadfast_tracking_code"
    | "steadfast_status"
    | "order_status"
    | "sent_to_steadfast_at"
    | "steadfast_consignment_id"
    | "bkash_paid"
    | "refunded"
  >,
  status: OrderStatus,
  own: Set<string>,
  why: string,
  /** Cancelling: how much of the bKash money stays here for the delivery. The rest goes back to the customer. */
  keep = 0,
): Promise<CancelResult | void> {
  if (order.shopify_order_id === null) return // not a Shopify order, so there is nothing to change there
  if (status === "complete") {
    // Shopify only says "on its way" now that it's delivered, so either of our own emails takes its place.
    const notify = !own.has("order_sent") && !own.has("order_complete")
    await markFulfilledAndDelivered(creds, await token(), order.shopify_order_id, { number: order.steadfast_tracking_code }, notify)
  } else if (status === "cancelled") {
    // A parcel that already left isn't on the shelf: its products go back into stock when it's received.
    const note = `Cancelled by DakghorOS: ${why}`
    const result = await cancelOrder(creds, await token(), order.shopify_order_id, note, !wasSent(order), keep === 0, !own.has(cancelEvent(order, order.steadfast_status)))
    const back = Math.round((Number(order.bkash_paid) - Number(order.refunded) - keep) * 100) / 100
    if (keep > 0 && back > 0 && (!result.already || !result.payment)) {
      // The order is cancelled by now, so a refund Shopify refuses must not stop the rest.
      try {
        await recordBkashRefund(creds, await token(), order.shopify_order_id, back, !own.has("refund_sent"))
      } catch (e) {
        result.refundProblem = `cancelled, but Shopify did not record the ${formatTaka(back)} refund: ${errorMessage(e)}`
      }
    }
    return result
  } else {
    await setFulfillmentStage(creds, await token(), order.shopify_order_id, status, order.order_status === "complete")
  }
}

/** What a cancelled order becomes here. `waiting`: its parcel is on the way back and has to be received. */
export function cancelledChange(order: OrderRow | CancelFields, result: CancelResult | void, keep: number) {
  // Everything was already sent back from Shopify, so nothing was kept.
  const kept = result?.already && result.payment === "refunded" ? 0 : keep
  const paid = Number(order.bkash_paid)
  return {
    order_status: "cancelled" as const,
    bkash_kept: kept,
    // Stays on the Dashboard until it was sent, together with what still had to be sent before.
    refund_due: Math.round((Number(order.refund_due) + Math.max(0, paid - Number(order.refunded) - kept)) * 100) / 100,
    refunded: 0, // part of what is sent back now
    payment_status: kept > 0
      ? ("delivery_paid" as const)
      : order.bkash_paid > 0 // part of it was paid, so that part is sent back
      ? ("refunded" as const)
      : result?.payment || (isPaid(order.payment_status) ? ("refunded" as const) : ("voided" as const)),
    return_state: wasSent(order) && (!result || result.restocked === "no") ? "waiting" : null,
  }
}

/** What the user has to know about the bKash money of a cancelled order; null when there was none. */
export function bkashNote(order: Pick<OrderRow, "order_number" | "bkash_paid" | "refunded">, kept: number): string | null {
  const paid = Number(order.bkash_paid)
  if (!paid) return null
  const back = Math.max(0, Math.round((paid - Number(order.refunded) - kept) * 100) / 100)
  return (
    ` ${order.order_number}:` +
    (kept ? ` ${formatTaka(kept)} kept for the delivery.` : "") +
    (back ? ` Send ${formatTaka(back)} back by bKash.` : "")
  )
}

type CancelFields = Pick<OrderRow, "bkash_paid" | "refunded" | "refund_due" | "payment_status" | "order_status" | "sent_to_steadfast_at" | "steadfast_consignment_id">

async function loadOrders(ctx: BusinessContext, status: OrderStatus): Promise<OrderRow[]> {
  const orders: OrderRow[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await ctx.supabase
      .from("orders")
      .select("*")
      .eq("business_id", ctx.business.id)
      .eq("order_status", status)
      // Least recently checked first, so a capped run still gets round to every order over a few runs.
      .order("steadfast_checked_at", { ascending: true, nullsFirst: true })
      .order("shopify_created_at", { ascending: true })
      .range(from, from + 999)
    if (error) throw error
    orders.push(...data)
    if (data.length < 1000) break
  }
  return orders
}

/** A run is never longer than this (the functions stop after 5 minutes), so an older mark was left by a crash. */
const LOCK_MS = 6 * 60 * 1000

/**
 * Checks every Pending and Processing order in Steadfast, then the payouts. Runs from the button and by itself every
 * few hours, but never twice at the same time: an order could then be cancelled and refunded two times.
 */
export async function syncOrders(ctx: BusinessContext): Promise<SyncResult> {
  const startedAt = new Date().toISOString()
  const { data: claimed, error } = await ctx.supabase
    .from("businesses")
    .update({ sync_started_at: startedAt })
    .eq("id", ctx.business.id)
    .or(`sync_started_at.is.null,sync_started_at.lt.${new Date(Date.now() - LOCK_MS).toISOString()}`)
    .select("id, steadfast_rejections")
  if (error) return fail(errorMessage(error))
  if (!claimed.length) return fail("A sync is already running. Try again in a minute.")
  try {
    return await sync(ctx, claimed[0].steadfast_rejections ?? [])
  } finally {
    await ctx.supabase.from("businesses").update({ sync_started_at: null }).eq("id", ctx.business.id).eq("sync_started_at", startedAt)
  }
}

async function sync(ctx: BusinessContext, earlierRejections: string[]): Promise<SyncResult> {
  const [sfCreds, shopCreds] = await Promise.all([getSteadfastCredentials(ctx), getShopifyCredentials(ctx)])
  if (!sfCreds) return fail("Connect Steadfast in Settings first.")
  if (!shopCreds) return fail("Connect Shopify in Settings first.")
  const token = shopifySession(shopCreds)
  const own = await ownEmails(ctx)

  // Changes made in Shopify come in live; this catches any message that never arrived.
  const problems: string[] = []
  let edited: string[] = []
  try {
    edited = await refreshOrders(ctx, shopCreds)
  } catch (e) {
    problems.push(`Changes made in Shopify: ${errorMessage(e)}`)
  }

  let processing: OrderRow[]
  let pending: OrderRow[]
  try {
    ;[processing, pending] = await Promise.all([loadOrders(ctx, "processing"), loadOrders(ctx, "pending")])
  } catch (e) {
    return fail(errorMessage(e))
  }
  // Prove the keys work once, so a 401 on a single order below can't be mistaken for wrong keys.
  try {
    await getBalance(sfCreds)
  } catch (e) {
    return fail(`Sync stopped: ${errorMessage(e)}`)
  }

  const since = Date.now() - REJECTION_WINDOW_MS
  const rejections = earlierRejections.filter((t) => new Date(t).getTime() > since)
  const budget = Math.min(MAX_REJECTIONS_PER_RUN, MAX_REJECTIONS_IN_WINDOW - rejections.length)

  const counts = { complete: 0, cancelled: 0, processing: 0, notFound: 0, unchecked: 0 }
  let stopped: string | null = null
  let rejectedThisRun = 0
  let bkashNotes = ""

  async function check(listed: OrderRow) {
    let order = listed
    if (stopped) return void counts.unchecked++
    const byInvoice = !order.steadfast_consignment_id
    // Invoice lookups are the ones that can come back 401; never start one we can't afford.
    if (byInvoice && rejectedThisRun >= budget) return void counts.unchecked++
    const now = new Date().toISOString()
    try {
      const lookup = await getDeliveryStatus(
        sfCreds!,
        byInvoice ? { invoice: order.order_number } : { consignmentId: order.steadfast_consignment_id! },
      )
      if (!lookup.found) {
        counts.notFound++
        if (lookup.rejected) {
          rejectedThisRun++
          rejections.push(now)
        }
        await ctx.supabase.from("orders").update({ steadfast_checked_at: now }).eq("id", order.id)
        return
      }
      const status = orderStatusFromSteadfast(lookup.deliveryStatus)
      const info = { steadfast_status: lookup.deliveryStatus, steadfast_checked_at: now }
      let cancelled: ReturnType<typeof cancelledChange> | null = null
      if (status === "complete" || status === "cancelled") {
        // It may have been changed by hand since this run started, which must not be done over.
        const { data: latest, error: readError } = await ctx.supabase.from("orders").select("*").eq("id", order.id).single()
        if (readError) throw readError
        if (latest.order_status !== order.order_status) return
        order = latest
        try {
          // "unknown" is a parcel deleted before Steadfast took it, so there was no delivery to pay for.
          const keep = status === "cancelled" && lookup.deliveryStatus !== "unknown" ? deliveryKept(order) : 0
          const why = `Steadfast says ${lookup.deliveryStatus.replaceAll("_", " ")}`
          const result = await pushToShopify(shopCreds!, token, { ...order, steadfast_status: lookup.deliveryStatus }, status, own, why, keep)
          if (status === "cancelled") {
            cancelled = cancelledChange(order, result, keep)
            if (result?.refundProblem) problems.push(`${order.order_number}: ${result.refundProblem}`)
            bkashNotes += bkashNote(order, cancelled.bkash_kept) ?? ""
            if (result?.restocked === "now") await recordOrderStock(ctx, shopCreds!, [order.id], "cancel")
          }
        } catch (e) {
          problems.push(`${order.order_number}: Steadfast says ${lookup.deliveryStatus.replaceAll("_", " ")}, but Shopify: ${errorMessage(e)} Left as ${orderLabel(order.order_status)}.`)
          await ctx.supabase.from("orders").update(info).eq("id", order.id)
          return
        }
      }
      if (status === "processing" && order.order_status === "pending") {
        try {
          await pushToShopify(shopCreds!, token, order, "processing", own, "booked in Steadfast")
        } catch (e) {
          problems.push(`${order.order_number}: now Processing, but Shopify could not mark it in progress: ${errorMessage(e)}`)
        }
      }
      counts[status as "complete" | "cancelled" | "processing"]++
      const { error } = await ctx.supabase
        .from("orders")
        .update({ ...info, order_status: status, ...cancelled })
        .eq("id", order.id)
        .eq("order_status", order.order_status)
      if (error) problems.push(`${order.order_number}: ${error.message}`)
    } catch (e) {
      if (e instanceof SteadfastAuthError) stopped = e.message
      else problems.push(`${order.order_number}: ${errorMessage(e)}`)
    }
  }

  // Orders with a consignment ID can be checked in parallel; invoice lookups go one at a time so the
  // 401 budget is never overshot.
  const all = [...processing, ...pending]
  await eachLimit(
    all.filter((o) => o.steadfast_consignment_id),
    SYNC_CONCURRENCY,
    check,
  )
  for (const order of all.filter((o) => !o.steadfast_consignment_id)) await check(order)

  await ctx.supabase
    .from("businesses")
    .update({ steadfast_rejections: rejections.filter((t) => new Date(t).getTime() > since) })
    .eq("id", ctx.business.id)

  // Payments: read Steadfast payouts and mark paid-out orders Paid (COD). Their parcels also fill in
  // consignment IDs for orders booked outside DakghorOS.
  let paymentNote = ""
  if (!stopped) {
    try {
      const payouts = await syncPayouts(ctx, sfCreds, shopCreds, token)
      problems.push(...payouts.problems)
      const n = payouts.paidOrders.length
      paymentNote =
        ` Payments: ${payouts.newPayouts} new payout${payouts.newPayouts === 1 ? "" : "s"}` +
        `, ${n} order${n === 1 ? "" : "s"} marked Paid (COD).`
    } catch (e) {
      problems.push(`Payments: ${errorMessage(e)}`)
    }
  }

  try {
    await sendOrderMoney(ctx, shopCreds, await token())
  } catch (e) {
    problems.push(`Courier fees and profit in Shopify: ${errorMessage(e)}`)
  }

  const checked = all.length - counts.unchecked
  const summary =
    (all.length
      ? `Checked ${checked} of ${all.length} order${all.length === 1 ? "" : "s"}: ` +
        `${counts.complete} complete, ${counts.cancelled} cancelled, ${counts.processing} processing` +
        (counts.notFound ? `, ${counts.notFound} not in Steadfast yet` : "") +
        "."
      : "No Pending or Processing orders to check.") +
    paymentNote +
    (edited.length ? ` Changed in Shopify: ${edited.slice(0, 10).join("; ")}.` : "") +
    bkashNotes +
    (counts.unchecked && !stopped
      ? ` ${counts.unchecked} left for the next run, to keep your Steadfast keys from being locked. Run Sync again in about 5 minutes.`
      : "")
  if (stopped) return fail(`Sync stopped: ${stopped}`, problems)
  return { ok: problems.length === 0, message: summary, details: problems }
}
