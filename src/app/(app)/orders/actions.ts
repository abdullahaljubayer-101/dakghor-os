"use server"

import { refresh } from "next/cache"
import { z } from "zod"

import {
  getShopifyCredentials,
  getSteadfastCredentials,
  requireBusiness,
  type SessionContext,
  type ShopifyCredentials,
} from "@/lib/dal"
import type { Json, OrderRow, OrderStatus } from "@/lib/database.types"
import { eachLimit } from "@/lib/each-limit"
import { importNewOrders } from "@/lib/order-import"
import { refreshOrders } from "@/lib/order-refresh"
import { saveConsignmentIds, syncPayouts } from "@/lib/payouts"
import { recordOrderStock } from "@/lib/stock"
import {
  cancelOrder,
  getAccessToken,
  markAsPaid,
  markFulfilledAndDelivered,
  setFulfillmentStage,
  ShopifyError,
  type CancelResult,
} from "@/lib/integrations/shopify"
import { recordBkashRefund } from "@/lib/integrations/shopify-orders"
import {
  bulkCreateOrders,
  getBalance,
  getDeliveryStatus,
  getPaidConsignments,
  SteadfastAuthError,
  SteadfastError,
  type SteadfastParcel,
} from "@/lib/integrations/steadfast"
import {
  bookingDetails,
  courierCodAmount,
  deliveryKept,
  formatTaka,
  fullAddress,
  isOrderStatus,
  isPaid,
  isPaymentStatus,
  itemsNote,
  LIVE_SOURCES,
  normalizeBdPhone,
  orderItems,
  orderLabel,
  orderStatusFromSteadfast,
  paymentLabel,
  wasSent,
} from "@/lib/orders"

export interface ActionResult {
  ok: boolean
  message: string
  /** Per-order problems, e.g. "LB1441: phone number is not valid". */
  details?: string[]
}

const fail = (message: string, details?: string[]): ActionResult => ({ ok: false, message, details })
const idsSchema = z.array(z.uuid()).min(1, "Select at least one order.").max(1000)

function errorMessage(e: unknown): string {
  if (e instanceof ShopifyError || e instanceof SteadfastError) return e.message
  console.error(e)
  return "Something went wrong. Please try again."
}

// ---------- Shared helpers ----------

/** One Shopify token per action, fetched only when an order actually needs a Shopify update. */
function shopifySession(creds: ShopifyCredentials) {
  let token: Promise<string> | null = null
  return () => (token ??= getAccessToken(creds))
}

// ---------- Fetch orders from Shopify ----------

export async function fetchOrdersAction(): Promise<ActionResult> {
  const ctx = await requireBusiness()
  const creds = await getShopifyCredentials(ctx)
  if (!creds) return fail("Connect Shopify in Settings first.")
  const firstFetch = !ctx.business.shopify_last_order_created_at

  const { added, error } = await importNewOrders(ctx, creds)
  if (error) {
    refresh()
    return fail(added ? `Fetched ${added} new orders, then stopped: ${errorMessage(error)}` : errorMessage(error))
  }

  // Orders that were already here may have been paid or changed in Shopify since.
  let changed: string[] = []
  if (!firstFetch) {
    try {
      changed = await refreshOrders(ctx, creds)
    } catch (e) {
      refresh()
      return fail(`Fetched ${added} new order${added === 1 ? "" : "s"}, but could not check the others for changes: ${errorMessage(e)}`)
    }
  }

  // First fetch: recover consignment IDs of parcels booked before DakghorOS from Steadfast's payment history.
  let idNote = ""
  if (firstFetch && added) {
    const sf = await getSteadfastCredentials(ctx)
    if (sf) {
      try {
        const saved = await saveConsignmentIds(ctx, await getPaidConsignments(sf))
        idNote = ` Found ${saved} consignment ID${saved === 1 ? "" : "s"} in Steadfast's payment history.`
      } catch (e) {
        idNote = ` Could not look up consignment IDs: ${errorMessage(e)}`
      }
    }
  }

  refresh()
  return {
    ok: true,
    message: (added ? `Fetched ${added} new order${added === 1 ? "" : "s"}.` : "No new orders.") +
      (changed.length ? ` ${changed.length} changed in Shopify.` : "") +
      idNote,
    details: changed,
  }
}

// ---------- Send to Steadfast ----------

const INVOICE_PATTERN = /^[A-Za-z0-9_-]{1,100}$/

export async function sendToSteadfastAction(orderIds: string[]): Promise<ActionResult> {
  const parsed = idsSchema.safeParse(orderIds)
  if (!parsed.success) return fail(parsed.error.issues[0].message)

  const ctx = await requireBusiness()
  const creds = await getSteadfastCredentials(ctx)
  if (!creds) return fail("Connect Steadfast in Settings first.")

  // The rider must not collect money that was already paid, so look at Shopify one last time.
  const shopCreds = await getShopifyCredentials(ctx)
  if (!shopCreds) return fail("Connect Shopify in Settings first.")
  let changed: string[]
  try {
    changed = await refreshOrders(ctx, shopCreds, { ids: parsed.data })
  } catch (e) {
    return fail(`Nothing was sent, because Shopify could not be checked for changes: ${errorMessage(e)}`)
  }

  const { data: orders, error } = await ctx.supabase.from("orders").select("*").in("id", parsed.data).in("source", LIVE_SOURCES)
  if (error) return fail(errorMessage(error))

  const problems: string[] = []
  const toSend: { order: OrderRow; parcel: SteadfastParcel }[] = []

  for (const order of orders) {
    if (order.steadfast_consignment_id) {
      problems.push(`${order.order_number}: already sent to Steadfast.`)
      continue
    }
    if (order.order_status !== "pending" && order.order_status !== "hold") {
      problems.push(`${order.order_number}: only Pending or Hold orders can be sent.`)
      continue
    }
    const phone = normalizeBdPhone(order.phone)
    if (!phone) {
      problems.push(`${order.order_number}: phone number "${order.phone}" is not a valid 11-digit 01 number.`)
      continue
    }
    if (!order.customer_name.trim()) {
      problems.push(`${order.order_number}: customer name is missing.`)
      continue
    }
    const address = fullAddress(order)
    if (!address) {
      problems.push(`${order.order_number}: address is missing.`)
      continue
    }
    if (!INVOICE_PATTERN.test(order.order_number)) {
      problems.push(`${order.order_number}: order ID has characters Steadfast does not accept.`)
      continue
    }
    toSend.push({
      order,
      parcel: {
        invoice: order.order_number,
        recipient_name: order.customer_name.slice(0, 100),
        recipient_phone: phone,
        recipient_address: address.slice(0, 490),
        cod_amount: courierCodAmount(order),
        recipient_email: order.email || undefined,
        note: itemsNote(orderItems(order)).slice(0, 480) || undefined,
      },
    })
  }

  if (!toSend.length) return fail("Nothing was sent.", problems)

  let results
  try {
    results = await bulkCreateOrders(
      creds,
      toSend.map((t) => t.parcel),
    )
  } catch (e) {
    return fail(errorMessage(e), problems)
  }

  let sent = 0
  const booked: OrderRow[] = []
  const now = new Date().toISOString()
  for (const result of results) {
    const entry = toSend.find((t) => t.parcel.invoice === result.invoice)
    if (!entry) continue
    if (!result.consignmentId) {
      problems.push(`${result.invoice}: ${result.error}`)
      continue
    }
    const { error: updateError } = await ctx.supabase
      .from("orders")
      .update({
        steadfast_consignment_id: result.consignmentId,
        steadfast_tracking_code: result.trackingCode,
        steadfast_status: "in_review",
        sent_to_steadfast_at: now,
        order_status: "processing",
        booked: bookingDetails(entry.order) as unknown as Json,
      })
      .eq("id", entry.order.id)
    if (updateError) problems.push(`${result.invoice}: booked in Steadfast but not saved here (${updateError.message}).`)
    else {
      sent++
      booked.push(entry.order)
    }
  }

  // Mirror "Processing" in Shopify as "In progress". The parcel is booked either way, so this never undoes a send.
  if (booked.length) {
    const token = shopifySession(shopCreds)
    await eachLimit(booked, 4, async (o) => {
      try {
        await pushToShopify(shopCreds, token, o, "processing", "booked in Steadfast")
      } catch (e) {
        problems.push(`${o.order_number}: sent, but Shopify could not mark it in progress: ${errorMessage(e)}`)
      }
    })
  }

  refresh()
  const message = `Sent ${sent} of ${orders.length} selected order${orders.length === 1 ? "" : "s"} to Steadfast.` +
    (changed.length ? ` Updated from Shopify first: ${changed.join("; ")}.` : "")
  return { ok: sent > 0 && problems.length === 0, message: sent ? message : "Nothing was sent.", details: problems }
}

// ---------- Sync order status (Steadfast -> DakghorOS + Shopify) ----------

const SYNC_CONCURRENCY = 6
// Steadfast answers 401 for an order it doesn't know (e.g. a Pending order not sent yet), and 10 of those in
// 5 minutes lock the keys for an hour. Keep a rolling count across runs and stay under it.
const REJECTION_WINDOW_MS = 6 * 60 * 1000
const MAX_REJECTIONS_IN_WINDOW = 8
const MAX_REJECTIONS_PER_RUN = 5

/** Applies the change to Shopify first; DakghorOS only changes if Shopify accepted it. */
async function pushToShopify(
  creds: ShopifyCredentials,
  token: () => Promise<string>,
  order: Pick<
    OrderRow,
    | "shopify_order_id"
    | "steadfast_tracking_code"
    | "order_status"
    | "sent_to_steadfast_at"
    | "steadfast_consignment_id"
    | "bkash_paid"
  >,
  status: OrderStatus,
  why: string,
  /** Cancelling: how much of the bKash money stays here for the delivery. The rest goes back to the customer. */
  keep = 0,
): Promise<CancelResult | void> {
  if (order.shopify_order_id === null) return // not a Shopify order, so there is nothing to change there
  if (status === "complete") {
    await markFulfilledAndDelivered(creds, await token(), order.shopify_order_id, {
      number: order.steadfast_tracking_code,
    })
  } else if (status === "cancelled") {
    // A parcel that already left isn't on the shelf: its products go back into stock when it's received.
    const note = `Cancelled by DakghorOS: ${why}`
    const result = await cancelOrder(creds, await token(), order.shopify_order_id, note, !wasSent(order), keep === 0)
    const back = Math.round((Number(order.bkash_paid) - keep) * 100) / 100
    if (keep > 0 && back > 0 && (!result.already || !result.payment)) {
      // The order is cancelled by now, so a refund Shopify refuses must not stop the rest.
      try {
        await recordBkashRefund(creds, await token(), order.shopify_order_id, back)
      } catch (e) {
        result.refundProblem = `cancelled, but Shopify did not record the ${formatTaka(back)} refund: ${errorMessage(e)}`
      }
    }
    return result
  } else {
    await setFulfillmentStage(creds, await token(), order.shopify_order_id, status)
  }
}

/** What a cancelled order becomes here. `waiting`: its parcel is on the way back and has to be received. */
function cancelledChange(order: OrderRow | CancelFields, result: CancelResult | void, keep: number) {
  // Everything was already sent back from Shopify, so nothing was kept.
  const kept = result?.already && result.payment === "refunded" ? 0 : keep
  return {
    order_status: "cancelled" as const,
    bkash_kept: kept,
    payment_status: kept > 0
      ? ("delivery_paid" as const)
      : order.bkash_paid > 0 // part of it was paid, so that part is sent back
      ? ("refunded" as const)
      : result?.payment || (isPaid(order.payment_status) ? ("refunded" as const) : ("voided" as const)),
    return_state: wasSent(order) && (!result || result.restocked === "no") ? "waiting" : null,
  }
}

/** What the user has to know about the bKash money of a cancelled order; null when there was none. */
function bkashNote(order: Pick<OrderRow, "order_number" | "bkash_paid">, kept: number): string | null {
  const paid = Number(order.bkash_paid)
  if (!paid) return null
  const back = Math.round((paid - kept) * 100) / 100
  return (
    ` ${order.order_number}:` +
    (kept ? ` ${formatTaka(kept)} kept for the delivery.` : "") +
    (back ? ` Send ${formatTaka(back)} back by bKash.` : "")
  )
}

type CancelFields = Pick<OrderRow, "bkash_paid" | "payment_status" | "order_status" | "sent_to_steadfast_at" | "steadfast_consignment_id">

async function loadOrders(ctx: SessionContext, status: OrderStatus): Promise<OrderRow[]> {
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

export async function syncOrderStatusAction(): Promise<ActionResult> {
  const ctx = await requireBusiness()
  const [sfCreds, shopCreds] = await Promise.all([getSteadfastCredentials(ctx), getShopifyCredentials(ctx)])
  if (!sfCreds) return fail("Connect Steadfast in Settings first.")
  if (!shopCreds) return fail("Connect Shopify in Settings first.")
  const token = shopifySession(shopCreds)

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
  const rejections = (ctx.business.steadfast_rejections ?? []).filter((t) => new Date(t).getTime() > since)
  const budget = Math.min(MAX_REJECTIONS_PER_RUN, MAX_REJECTIONS_IN_WINDOW - rejections.length)

  const counts = { complete: 0, cancelled: 0, processing: 0, notFound: 0, unchecked: 0 }
  const problems: string[] = []
  let stopped: string | null = null
  let rejectedThisRun = 0
  let bkashNotes = ""

  async function check(order: OrderRow) {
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
        try {
          // "unknown" is a parcel deleted before Steadfast took it, so there was no delivery to pay for.
          const keep = status === "cancelled" && lookup.deliveryStatus !== "unknown" ? deliveryKept(order) : 0
          const why = `Steadfast says ${lookup.deliveryStatus.replaceAll("_", " ")}`
          const result = await pushToShopify(shopCreds!, token, order, status, why, keep)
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
          await pushToShopify(shopCreds!, token, order, "processing", "booked in Steadfast")
        } catch (e) {
          problems.push(`${order.order_number}: now Processing, but Shopify could not mark it in progress: ${errorMessage(e)}`)
        }
      }
      counts[status as "complete" | "cancelled" | "processing"]++
      const { error } = await ctx.supabase
        .from("orders")
        .update({ ...info, order_status: status, ...cancelled })
        .eq("id", order.id)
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

  refresh()
  const checked = all.length - counts.unchecked
  const summary =
    (all.length
      ? `Checked ${checked} of ${all.length} order${all.length === 1 ? "" : "s"}: ` +
        `${counts.complete} complete, ${counts.cancelled} cancelled, ${counts.processing} processing` +
        (counts.notFound ? `, ${counts.notFound} not in Steadfast yet` : "") +
        "."
      : "No Pending or Processing orders to check.") +
    paymentNote +
    bkashNotes +
    (counts.unchecked && !stopped
      ? ` ${counts.unchecked} left for the next run, to keep your Steadfast keys from being locked. Run Sync again in about 5 minutes.`
      : "")
  if (stopped) return fail(`Sync stopped: ${stopped}`, problems)
  return { ok: problems.length === 0, message: summary, details: problems }
}

// ---------- Update statuses (bulk or one order) ----------

const updateSchema = z.object({
  ids: idsSchema,
  paymentStatus: z.string().nullable().refine((v) => v === null || isPaymentStatus(v), "Unknown payment status."),
  orderStatus: z.string().nullable().refine((v) => v === null || isOrderStatus(v), "Unknown order status."),
})

export async function updateStatusesAction(input: {
  ids: string[]
  paymentStatus: string | null
  orderStatus: string | null
}): Promise<ActionResult> {
  const parsed = updateSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  const { ids, paymentStatus, orderStatus } = parsed.data
  if (!paymentStatus && !orderStatus) return fail("Choose a payment status or an order status first.")
  const newPayment = paymentStatus && isPaymentStatus(paymentStatus) ? paymentStatus : null
  const target = orderStatus && isOrderStatus(orderStatus) ? orderStatus : null
  if (newPayment === "partially_refunded") return fail("Partially refunded only comes from Shopify.")
  if (newPayment === "delivery_paid") return fail("Delivery paid is set when a parcel comes back and its delivery was paid by bKash.")
  // Voided and Refunded mean the order is cancelled (that's how Shopify voids or refunds it).
  const cancelsByPayment = newPayment === "voided" || newPayment === "refunded"
  if (cancelsByPayment && target && target !== "cancelled") {
    return fail(`${paymentLabel(newPayment)} cancels the order. Leave Order on "no change" or pick Cancelled.`)
  }

  const ctx = await requireBusiness()
  const { data: orders, error } = await ctx.supabase
    .from("orders")
    .select("*")
    .eq("business_id", ctx.business.id)
    .in("id", ids)
    .in("source", LIVE_SOURCES)
  if (error) return fail(errorMessage(error))

  // Every change Shopify can show is made there first; an order Shopify refuses is left unchanged here.
  // Shopify can't take a paid order back to unpaid, so that change stays in DakghorOS only.
  const problems: string[] = []
  type Change = Partial<Pick<OrderRow, "payment_status" | "order_status" | "return_state" | "bkash_paid" | "bkash_kept" | "booked" | "shopify_paid_seen">>
  const updates: { id: string; change: Change }[] = []
  let creds: ShopifyCredentials | null | undefined
  let token: (() => Promise<string>) | null = null
  async function shopify() {
    if (creds === undefined) {
      creds = await getShopifyCredentials(ctx)
      if (creds) token = shopifySession(creds)
    }
    if (!creds || !token) throw new Error("Connect Shopify in Settings first: status changes are also made in Shopify.")
    return { creds, token }
  }
  let usedShopify = false
  let bkashNotes = ""

  await eachLimit(orders, 4, async (o) => {
    const wantsCancel = (target === "cancelled" || cancelsByPayment) && o.order_status !== "cancelled"
    if (wantsCancel && newPayment === "voided" && (isPaid(o.payment_status) || Number(o.bkash_paid))) {
      return void problems.push(`${o.order_number}: it's paid, so it can't be voided. Choose Refunded instead.`)
    }
    if (wantsCancel && newPayment === "refunded" && !isPaid(o.payment_status) && !Number(o.bkash_paid)) {
      return void problems.push(`${o.order_number}: nothing was paid, so there's nothing to refund. Choose Voided instead.`)
    }
    const change: Change = {}
    try {
      if (wantsCancel) {
        const { creds, token } = await shopify()
        usedShopify = true
        // Choosing Refunded sends everything back; Cancelled keeps the delivery charge of a parcel that was sent.
        const keep = newPayment === "refunded" ? 0 : deliveryKept(o)
        const result = await pushToShopify(creds, token, o, "cancelled", "set by hand in DakghorOS", keep)
        const cancelled = cancelledChange(o, result, keep)
        Object.assign(change, cancelled)
        if (result?.refundProblem) problems.push(`${o.order_number}: ${result.refundProblem}`)
        bkashNotes += bkashNote(o, cancelled.bkash_kept) ?? ""
        if (result?.restocked === "now") await recordOrderStock(ctx, creds, [o.id], "cancel")
      } else {
        if (target && o.order_status !== target) {
          const { creds, token } = await shopify()
          usedShopify = true
          await pushToShopify(creds, token, o, target, "set by hand in DakghorOS")
          change.order_status = target
        }
        if (newPayment === "refunded" && o.payment_status === "delivery_paid") {
          // The delivery charge was kept, and is sent back after all.
          const { creds, token } = await shopify()
          usedShopify = true
          if (o.shopify_order_id !== null) await recordBkashRefund(creds, await token(), o.shopify_order_id, Number(o.bkash_kept))
          change.payment_status = "refunded"
          change.bkash_kept = 0
          bkashNotes += ` ${o.order_number}: Send ${formatTaka(Number(o.bkash_kept))} back by bKash.`
        }
        if (newPayment && !cancelsByPayment && newPayment !== o.payment_status) {
          if (isPaid(newPayment) && !isPaid(o.payment_status) && o.order_status !== "cancelled") {
            const { creds, token } = await shopify()
            usedShopify = true
            if (o.shopify_order_id !== null) await markAsPaid(creds, await token(), o.shopify_order_id)
          } else if (newPayment === "unpaid" && isPaid(o.payment_status)) {
            change.shopify_paid_seen = true
            problems.push(`${o.order_number}: Shopify can't mark a paid order unpaid, so that change is in DakghorOS only.`)
          }
          change.payment_status = newPayment
          // Not paid by bKash after all: takes that money out of the cash book again.
          if (o.payment_status === "paid_bkash") change.bkash_paid = 0
          // The COD changes with it, which Steadfast has to be told by hand.
          if (o.order_status === "processing" && !o.booked) change.booked = bookingDetails(o) as unknown as Json
        }
      }
    } catch (e) {
      return void problems.push(`${o.order_number}: Shopify: ${errorMessage(e)} Left unchanged.`)
    }
    if (Object.keys(change).length) updates.push({ id: o.id, change })
  })

  let n = 0
  for (const u of updates) {
    const { error: updateError } = await ctx.supabase
      .from("orders")
      .update(u.change)
      .eq("business_id", ctx.business.id)
      .eq("id", u.id)
    if (updateError) problems.push(updateError.message)
    else n++
  }

  refresh()
  const message = `Updated ${n} order${n === 1 ? "" : "s"}${usedShopify ? " (Shopify too)" : ""}.${bkashNotes}`
  const blocking = problems.filter((p) => !p.includes("DakghorOS only"))
  return { ok: blocking.length === 0 && n > 0, message: n ? message : "Nothing was updated.", details: problems }
}

// ---------- Printing ----------

export async function markPrintedAction(orderId: string): Promise<void> {
  if (!z.uuid().safeParse(orderId).success) return
  const ctx = await requireBusiness()
  await ctx.supabase
    .from("orders")
    .update({ printed_at: new Date().toISOString() })
    .eq("business_id", ctx.business.id)
    .eq("id", orderId)
  refresh()
}
