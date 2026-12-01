"use server"

import { refresh } from "next/cache"
import { z } from "zod"

import { getShopifyCredentials, getSteadfastCredentials, requireBusiness } from "@/lib/dal"
import type { OrderRow, OrderStatus } from "@/lib/database.types"
import { fetchOrdersSince, ShopifyError } from "@/lib/integrations/shopify"
import {
  bulkCreateOrders,
  getBalance,
  getDeliveryStatus,
  SteadfastAuthError,
  SteadfastError,
  type SteadfastParcel,
} from "@/lib/integrations/steadfast"
import {
  codAmount,
  isOrderStatus,
  isPaymentStatus,
  itemsNote,
  normalizeBdPhone,
  orderItems,
  orderStatusFromSteadfast,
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

// ---------- Fetch orders from Shopify ----------

export async function fetchOrdersAction(): Promise<ActionResult> {
  const ctx = await requireBusiness()
  const creds = await getShopifyCredentials(ctx)
  if (!creds) return fail("Connect Shopify in Settings first.")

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
        customer_note: o.customerNote,
        total_amount: o.total,
        items: o.items as unknown as OrderRow["items"],
        order_status: (o.cancelled ? "cancelled" : "pending") as OrderStatus,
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

  refresh()
  return { ok: true, message: added ? `Fetched ${added} new order${added === 1 ? "" : "s"}.` : "No new orders." }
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
        cod_amount: codAmount(order),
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
    else sent++
  }

  refresh()
  const message = `Sent ${sent} of ${orders.length} selected order${orders.length === 1 ? "" : "s"} to Steadfast.`
  return { ok: sent > 0 && problems.length === 0, message: sent ? message : "Nothing was sent.", details: problems }
}

// ---------- Sync status from Steadfast ----------

const SYNC_CONCURRENCY = 8
// Steadfast locks the keys for an hour after 10 failed requests in 5 minutes, and it answers 401 for parcels it
// doesn't know. Stop well before that limit: with 8 lookups in flight, at most 2 + 7 = 9 can fail in one sync.
const MAX_REJECTED_LOOKUPS = 2

export async function syncSteadfastAction(): Promise<ActionResult> {
  const ctx = await requireBusiness()
  const creds = await getSteadfastCredentials(ctx)
  if (!creds) return fail("Connect Steadfast in Settings first.")

  // The very first sync checks every open order (to catch up old ones), later syncs only Processing orders.
  const firstSync = !ctx.business.steadfast_initial_sync_at
  const statuses: OrderStatus[] = firstSync ? ["pending", "hold", "processing"] : ["processing"]

  const orders: OrderRow[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await ctx.supabase
      .from("orders")
      .select("*")
      .eq("business_id", ctx.business.id)
      .in("order_status", statuses)
      .order("shopify_created_at", { ascending: true })
      .range(from, from + 999)
    if (error) return fail(errorMessage(error))
    orders.push(...data)
    if (data.length < 1000) break
  }
  if (!orders.length) return { ok: true, message: firstSync ? "No orders to check yet." : "No Processing orders to check." }

  // Prove the keys work once, so a 401 on a single parcel below can't be mistaken for wrong keys.
  try {
    await getBalance(creds)
  } catch (e) {
    return fail(`Sync stopped: ${errorMessage(e)}`)
  }

  const counts = { complete: 0, cancelled: 0, processing: 0, notFound: 0 }
  const problems: string[] = []
  let stopped: string | null = null
  let rejected = 0
  let limitReached = false
  let next = 0

  async function worker() {
    while (!stopped && !limitReached && next < orders.length) {
      const order = orders[next++]
      try {
        const lookup = await getDeliveryStatus(
          creds!,
          order.steadfast_consignment_id
            ? { consignmentId: order.steadfast_consignment_id }
            : { invoice: order.order_number },
        )
        if (!lookup.found) {
          counts.notFound++
          if (lookup.rejected && ++rejected >= MAX_REJECTED_LOOKUPS) limitReached = true
          continue
        }
        const newStatus = orderStatusFromSteadfast(lookup.deliveryStatus)
        counts[newStatus as "complete" | "cancelled" | "processing"]++
        const { error } = await ctx.supabase
          .from("orders")
          .update({
            order_status: newStatus,
            steadfast_status: lookup.deliveryStatus,
            steadfast_checked_at: new Date().toISOString(),
          })
          .eq("id", order.id)
        if (error) problems.push(`${order.order_number}: ${error.message}`)
      } catch (e) {
        if (e instanceof SteadfastAuthError) stopped = e.message
        else problems.push(`${order.order_number}: ${errorMessage(e)}`)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(SYNC_CONCURRENCY, orders.length) }, worker))

  if (firstSync && !stopped) {
    await ctx.supabase
      .from("businesses")
      .update({ steadfast_initial_sync_at: new Date().toISOString() })
      .eq("id", ctx.business.id)
  }

  refresh()
  const checked = Math.min(next, orders.length)
  const summary =
    `Checked ${checked} order${checked === 1 ? "" : "s"}: ` +
    `${counts.complete} complete, ${counts.cancelled} cancelled, ${counts.processing} still processing` +
    (counts.notFound ? `, ${counts.notFound} not found in Steadfast` : "") +
    "." +
    (limitReached && checked < orders.length
      ? ` Stopped early after ${MAX_REJECTED_LOOKUPS} orders Steadfast didn't recognize, so your keys don't get locked out. ${orders.length - checked} left unchecked; run Sync again in 5 minutes.`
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

  const ctx = await requireBusiness()
  const changes: Partial<Pick<OrderRow, "payment_status" | "order_status">> = {}
  if (paymentStatus && isPaymentStatus(paymentStatus)) changes.payment_status = paymentStatus
  if (orderStatus && isOrderStatus(orderStatus)) changes.order_status = orderStatus

  const { data, error } = await ctx.supabase
    .from("orders")
    .update(changes)
    .eq("business_id", ctx.business.id)
    .in("id", ids)
    .select("id")
  if (error) return fail(errorMessage(error))

  refresh()
  const n = data.length
  return { ok: true, message: `Updated ${n} order${n === 1 ? "" : "s"}.` }
}
