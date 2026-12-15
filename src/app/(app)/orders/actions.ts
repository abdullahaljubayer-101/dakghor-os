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
import type { OrderRow, OrderStatus, PaymentStatus } from "@/lib/database.types"
import { syncPayouts } from "@/lib/payouts"
import {
  cancelOrder,
  editDeliveryAndDiscount,
  fetchOrdersSince,
  getAccessToken,
  markAsPaid,
  markFulfilledAndDelivered,
  setFulfillmentStage,
  ShopifyError,
} from "@/lib/integrations/shopify"
import {
  bulkCreateOrders,
  getBalance,
  getDeliveryStatus,
  getPaidConsignments,
  SteadfastAuthError,
  SteadfastError,
  type PaidConsignment,
  type SteadfastParcel,
} from "@/lib/integrations/steadfast"
import {
  courierCodAmount,
  DELIVERY_OPTIONS,
  formatTaka,
  isOrderStatus,
  isPaid,
  isPaymentStatus,
  itemsNote,
  itemsSubtotal,
  normalizeBdPhone,
  orderItems,
  orderLabel,
  orderStatusFromSteadfast,
  paymentLabel,
  pricingEditable,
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

/** Runs `fn` over `items` with at most `limit` in flight. */
async function eachLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>) {
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) await fn(items[next++])
    }),
  )
}

/** One Shopify token per action, fetched only when an order actually needs a Shopify update. */
function shopifySession(creds: ShopifyCredentials) {
  let token: Promise<string> | null = null
  return () => (token ??= getAccessToken(creds))
}

/** Fills in consignment IDs (and tracking codes) for orders that don't have one yet, matched by invoice. */
async function saveConsignmentIds(ctx: SessionContext, consignments: PaidConsignment[]): Promise<number> {
  if (!consignments.length) return 0
  const byInvoice = new Map(consignments.map((c) => [c.invoice, c]))
  const missing: { id: string; order_number: string; steadfast_tracking_code: string | null }[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await ctx.supabase
      .from("orders")
      .select("id, order_number, steadfast_tracking_code")
      .eq("business_id", ctx.business.id)
      .is("steadfast_consignment_id", null)
      .range(from, from + 999)
    if (error) throw error
    missing.push(...data)
    if (data.length < 1000) break
  }
  let saved = 0
  await eachLimit(
    missing.filter((o) => byInvoice.has(o.order_number)),
    10,
    async (o) => {
      const c = byInvoice.get(o.order_number)!
      const { error } = await ctx.supabase
        .from("orders")
        .update({
          steadfast_consignment_id: c.consignmentId,
          steadfast_tracking_code: o.steadfast_tracking_code ?? c.trackingCode,
        })
        .eq("id", o.id)
      if (!error) saved++
    },
  )
  return saved
}

// ---------- Fetch orders from Shopify ----------

export async function fetchOrdersAction(): Promise<ActionResult> {
  const ctx = await requireBusiness()
  const creds = await getShopifyCredentials(ctx)
  if (!creds) return fail("Connect Shopify in Settings first.")
  const firstFetch = !ctx.business.shopify_last_order_created_at

  let added = 0
  try {
    await fetchOrdersSince(creds, ctx.business.shopify_last_order_created_at, async (orders) => {
      const rows = orders.map((o) => ({
        business_id: ctx.business.id,
        shopify_order_id: o.shopifyOrderId,
        order_number: o.orderNumber,
        shopify_created_at: o.createdAt,
        customer_name: o.customerName,
        phone: normalizeBdPhone(o.phone) ?? o.phone,
        address: o.address,
        city: o.city,
        shipping_title: o.shippingTitle,
        delivery_charge: o.deliveryCharge,
        shopify_discount: o.shopifyDiscount,
        email: o.email,
        customer_note: o.customerNote,
        total_amount: o.total,
        items: o.items as unknown as OrderRow["items"],
        payment_status: o.paymentStatus,
        order_status: (o.cancelled ? "cancelled" : o.fulfilled ? "complete" : "pending") as OrderStatus,
      }))
      // Orders already in the app are left untouched (their statuses are yours).
      const { data, error } = await ctx.supabase
        .from("orders")
        .upsert(rows, { onConflict: "business_id,shopify_order_id", ignoreDuplicates: true })
        .select("id")
      if (error) throw error
      added += data?.length ?? 0

      // Remember how far we got, so the next fetch only asks for newer orders.
      const newest = orders.reduce((max, o) => (o.createdAt > max ? o.createdAt : max), orders[0].createdAt)
      const { error: bookmarkError } = await ctx.supabase
        .from("businesses")
        .update({ shopify_last_order_created_at: newest })
        .eq("id", ctx.business.id)
      if (bookmarkError) throw bookmarkError
    })
  } catch (e) {
    refresh()
    return fail(added ? `Fetched ${added} new orders, then stopped: ${errorMessage(e)}` : errorMessage(e))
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
    message: (added ? `Fetched ${added} new order${added === 1 ? "" : "s"}.` : "No new orders.") + idNote,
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

  const { data: orders, error } = await ctx.supabase.from("orders").select("*").in("id", parsed.data)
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
    const address = [order.address, order.city].filter((s) => s.trim()).join(", ")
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
      })
      .eq("id", entry.order.id)
    if (updateError) problems.push(`${result.invoice}: booked in Steadfast but not saved here (${updateError.message}).`)
    else {
      sent++
      booked.push(entry.order)
    }
  }

  // Mirror "Processing" in Shopify as "In progress". The parcel is booked either way, so this never undoes a send.
  const shopCreds = booked.length ? await getShopifyCredentials(ctx) : null
  if (shopCreds) {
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
  const message = `Sent ${sent} of ${orders.length} selected order${orders.length === 1 ? "" : "s"} to Steadfast.`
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
  order: Pick<OrderRow, "shopify_order_id" | "steadfast_tracking_code">,
  status: OrderStatus,
  why: string,
): Promise<PaymentStatus | null | void> {
  if (status === "complete") {
    await markFulfilledAndDelivered(creds, await token(), order.shopify_order_id, {
      number: order.steadfast_tracking_code,
    })
  } else if (status === "cancelled") {
    return cancelOrder(creds, await token(), order.shopify_order_id, `Cancelled by DakghorOS: ${why}`)
  } else {
    await setFulfillmentStage(creds, await token(), order.shopify_order_id, status)
  }
}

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
      let cancelledPayment: PaymentStatus | null = null
      if (status === "complete" || status === "cancelled") {
        try {
          const result = await pushToShopify(shopCreds!, token, order, status, `Steadfast says ${lookup.deliveryStatus.replaceAll("_", " ")}`)
          if (status === "cancelled") cancelledPayment = result || (isPaid(order.payment_status) ? "refunded" : "voided")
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
        .update({ ...info, order_status: status, ...(cancelledPayment ? { payment_status: cancelledPayment } : {}) })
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
      await saveConsignmentIds(
        ctx,
        payouts.parcels.map((p) => ({ consignmentId: p.consignmentId, invoice: p.invoice, trackingCode: null })),
      )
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
  // Voided and Refunded mean the order is cancelled (that's how Shopify voids or refunds it).
  const cancelsByPayment = newPayment === "voided" || newPayment === "refunded"
  if (cancelsByPayment && target && target !== "cancelled") {
    return fail(`${paymentLabel(newPayment)} cancels the order. Leave Order on "no change" or pick Cancelled.`)
  }

  const ctx = await requireBusiness()
  const { data: orders, error } = await ctx.supabase
    .from("orders")
    .select("id, order_number, order_status, payment_status, shopify_order_id, steadfast_tracking_code")
    .eq("business_id", ctx.business.id)
    .in("id", ids)
  if (error) return fail(errorMessage(error))

  // Every change Shopify can show is made there first; an order Shopify refuses is left unchanged here.
  // Shopify can't take a paid order back to unpaid, so that change stays in DakghorOS only.
  const problems: string[] = []
  const updates: { id: string; change: Partial<Pick<OrderRow, "payment_status" | "order_status">> }[] = []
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

  await eachLimit(orders, 4, async (o) => {
    const wantsCancel = (target === "cancelled" || cancelsByPayment) && o.order_status !== "cancelled"
    if (wantsCancel && newPayment === "voided" && isPaid(o.payment_status)) {
      return void problems.push(`${o.order_number}: it's paid, so it can't be voided. Choose Refunded instead.`)
    }
    if (wantsCancel && newPayment === "refunded" && !isPaid(o.payment_status)) {
      return void problems.push(`${o.order_number}: nothing was paid, so there's nothing to refund. Choose Voided instead.`)
    }
    const change: Partial<Pick<OrderRow, "payment_status" | "order_status">> = {}
    try {
      if (wantsCancel) {
        const { creds, token } = await shopify()
        usedShopify = true
        const result = await cancelOrder(creds, await token(), o.shopify_order_id, "Cancelled by hand in DakghorOS")
        change.order_status = "cancelled"
        change.payment_status = result ?? (isPaid(o.payment_status) ? "refunded" : "voided")
      } else {
        if (target && o.order_status !== target) {
          const { creds, token } = await shopify()
          usedShopify = true
          await pushToShopify(creds, token, o, target, "set by hand in DakghorOS")
          change.order_status = target
        }
        if (newPayment && !cancelsByPayment && newPayment !== o.payment_status) {
          if (isPaid(newPayment) && !isPaid(o.payment_status) && o.order_status !== "cancelled") {
            const { creds, token } = await shopify()
            usedShopify = true
            await markAsPaid(creds, await token(), o.shopify_order_id)
          } else if (newPayment === "unpaid" && isPaid(o.payment_status)) {
            problems.push(`${o.order_number}: Shopify can't mark a paid order unpaid, so that change is in DakghorOS only.`)
          }
          change.payment_status = newPayment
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
  const message = `Updated ${n} order${n === 1 ? "" : "s"}${usedShopify ? " (Shopify too)" : ""}.`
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

// ---------- Delivery charge and discount ----------

const pricingSchema = z.object({
  id: z.uuid(),
  delivery: z.string().refine((v) => DELIVERY_OPTIONS.some((o) => o.title === v), "Pick a delivery option."),
  discount: z.number().int("Use a whole number for the discount.").min(0, "The discount can't be negative."),
})

/** Changes an order's delivery option and discount; the total (and so the COD sent to Steadfast) follows. */
export async function updatePricingAction(input: {
  id: string
  delivery: string
  discount: number
}): Promise<ActionResult> {
  const parsed = pricingSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  const { id, delivery, discount } = parsed.data

  const ctx = await requireBusiness()
  const { data: order, error } = await ctx.supabase
    .from("orders")
    .select("*")
    .eq("business_id", ctx.business.id)
    .eq("id", id)
    .maybeSingle()
  if (error) return fail(errorMessage(error))
  if (!order) return fail("Order not found.")
  if (!pricingEditable(order)) {
    return fail(
      order.sent_to_steadfast_at
        ? "This order is already booked in Steadfast, so its COD can't change here."
        : "Only Pending and Hold orders can be changed.",
    )
  }

  const charge = DELIVERY_OPTIONS.find((o) => o.title === delivery)!.charge
  const subtotal = itemsSubtotal(order)
  const total = subtotal + charge - discount
  if (total < 0) return fail(`The discount can be at most ${formatTaka(subtotal + charge)}.`)

  const unchanged =
    order.shipping_title === delivery && Number(order.delivery_charge) === charge && Number(order.discount) === discount
  if (unchanged) return { ok: true, message: "Nothing changed." }

  // Shopify first (emailing the customer the updated order); if it refuses, nothing changes here either.
  const creds = await getShopifyCredentials(ctx)
  if (!creds) return fail("Connect Shopify in Settings first: delivery and discount changes are also made in Shopify.")
  try {
    await editDeliveryAndDiscount(creds, await getAccessToken(creds), order.shopify_order_id, {
      deliveryTitle: delivery,
      deliveryCharge: charge,
      discount,
      expectedTotal: total,
    })
  } catch (e) {
    return fail(`Shopify: ${errorMessage(e)} Nothing was changed.`)
  }

  const { error: saveError } = await ctx.supabase
    .from("orders")
    .update({ shipping_title: delivery, delivery_charge: charge, discount, total_amount: total })
    .eq("id", order.id)
  if (saveError) return fail(errorMessage(saveError))
  refresh()
  return { ok: true, message: `Saved in DakghorOS and Shopify. ${order.order_number} total is now ${formatTaka(total)}.` }
}
