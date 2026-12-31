"use server"

import { refresh } from "next/cache"
import { z } from "zod"

import {
  getShopifyCredentials,
  getSteadfastCredentials,
  requireBusiness,
  type ShopifyCredentials,
} from "@/lib/dal"
import type { Json, OrderRow } from "@/lib/database.types"
import { eachLimit } from "@/lib/each-limit"
import { importNewOrders } from "@/lib/order-import"
import { refreshOrders } from "@/lib/order-refresh"
import { bkashNote, cancelledChange, errorMessage, pushToShopify, shopifySession, syncOrders } from "@/lib/order-sync"
import { saveConsignmentIds } from "@/lib/payouts"
import { recordOrderStock } from "@/lib/stock"
import { markAsPaid } from "@/lib/integrations/shopify"
import { ownEmails, tellCustomers } from "@/lib/notifications/order-messages"
import { recordBkashRefund } from "@/lib/integrations/shopify-orders"
import {
  bulkCreateOrders,
  getPaidConsignments,
  type SteadfastParcel,
} from "@/lib/integrations/steadfast"
import {
  bookingDetails,
  keepBooked,
  courierCodAmount,
  deliveryKept,
  formatTaka,
  fullAddress,
  isOrderStatus,
  isPaid,
  isPaymentStatus,
  LIVE_SOURCES,
  normalizeBdPhone,
  paymentLabel,
} from "@/lib/orders"

export interface ActionResult {
  ok: boolean
  message: string
  /** Per-order problems, e.g. "LB1441: phone number is not valid". */
  details?: string[]
}

const fail = (message: string, details?: string[]): ActionResult => ({ ok: false, message, details })
const idsSchema = z.array(z.uuid()).min(1, "Select at least one order.").max(1000)

// ---------- Fetch orders from Shopify ----------

export async function fetchOrdersAction(): Promise<ActionResult> {
  const ctx = await requireBusiness()
  const creds = await getShopifyCredentials(ctx)
  if (!creds) return fail("Connect Shopify in Settings first.")
  const firstFetch = !ctx.business.shopify_last_order_created_at
  tellCustomers(ctx)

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
    if (Number(order.refund_asked) > 0) {
      problems.push(`${order.order_number}: it was refunded in Shopify. Open it and choose what to do first.`)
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
        note: bookingDetails(order).note || undefined,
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
  tellCustomers(ctx)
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
    const own = new Set<string>() // Shopify never emails about this step
    await eachLimit(booked, 4, async (o) => {
      try {
        await pushToShopify(shopCreds, token, o, "processing", own, "booked in Steadfast")
      } catch (e) {
        problems.push(`${o.order_number}: sent, but Shopify could not mark it in progress: ${errorMessage(e)}`)
      }
    })
  }

  refresh()
  const message =
    (orders.length === 1 ? `Sent ${orders[0].order_number} to Steadfast.` : `Sent ${sent} of ${orders.length} selected orders to Steadfast.`) +
    (changed.length ? ` Updated from Shopify first: ${changed.join("; ")}.` : "")
  return { ok: sent > 0 && problems.length === 0, message: sent ? message : "Nothing was sent.", details: problems }
}

// ---------- Sync order status (Steadfast -> DakghorOS + Shopify) ----------

export async function syncOrderStatusAction(): Promise<ActionResult> {
  const ctx = await requireBusiness()
  tellCustomers(ctx)
  const result = await syncOrders(ctx)
  refresh()
  return result
}

/** The bKash money of a cancelled order was sent back to the customer. */
export async function refundSentAction(id: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(id).success) return fail("Order not found.")
  const ctx = await requireBusiness()
  tellCustomers(ctx)
  const { data, error } = await ctx.supabase
    .from("orders")
    .update({ refund_due: 0 })
    .eq("business_id", ctx.business.id)
    .eq("id", id)
    .select("order_number")
    .maybeSingle()
  if (error || !data) return fail(error ? errorMessage(error) : "Order not found.")
  refresh()
  return { ok: true, message: `${data.order_number}: noted, the money was sent back.` }
}

/**
 * The order was refunded in Shopify but not cancelled. "cod": the rider collects that money instead. "leave": the
 * customer just got a part back, and the order goes on as paid.
 */
export async function refundedOrderAction(id: string, choice: "cod" | "leave"): Promise<ActionResult> {
  if (!z.uuid().safeParse(id).success || !["cod", "leave"].includes(choice)) return fail("Order not found.")
  const ctx = await requireBusiness()
  const { data: order, error } = await ctx.supabase.from("orders").select("*").eq("business_id", ctx.business.id).eq("id", id).maybeSingle()
  const asked = Number(order?.refund_asked)
  if (error || !order || !asked || !["pending", "hold", "processing"].includes(order.order_status)) {
    return fail(error ? errorMessage(error) : "This was already answered.")
  }
  const round = (n: number) => Math.round(n * 100) / 100
  const { data, error: saveError } = await ctx.supabase
    .from("orders")
    .update({
      refund_asked: 0,
      refund_due: round(Number(order.refund_due) + asked),
      ...(choice === "cod"
        ? {
            bkash_paid: round(Number(order.bkash_paid) - asked),
            payment_status: "unpaid" as const,
            refund_replaced: round(Number(order.refund_replaced) + asked),
            ...keepBooked(order),
          }
        : { refunded: round(Number(order.refunded) + asked) }),
    })
    .eq("id", id)
    .eq("updated_at", order.updated_at)
    .select("id")
  if (saveError || !data.length) return fail(saveError ? errorMessage(saveError) : "The order just changed. Please try again.")
  refresh()
  const message =
    choice === "cod"
      ? `The rider collects ${formatTaka(asked)}. Shopify keeps showing it as refunded.`
      : "The order goes on as paid."
  return { ok: true, message: `${order.order_number}: ${message} Send ${formatTaka(asked)} back by bKash.` }
}

/**
 * You deleted the order in Shopify, but it has money or a parcel here. Deleting it here too keeps what is written in
 * the cash book; keeping it cuts the link with Shopify, so it stays as it is.
 */
export async function deletedOrderAction(id: string, choice: "delete" | "keep"): Promise<ActionResult> {
  if (!z.uuid().safeParse(id).success || !["delete", "keep"].includes(choice)) return fail("Order not found.")
  const ctx = await requireBusiness()
  const orders = ctx.supabase.from("orders")
  const { data, error } = await (choice === "delete"
    ? orders.delete()
    : orders.update({ shopify_order_id: null, deleted_in_shopify_at: null })
  )
    .eq("business_id", ctx.business.id)
    .eq("id", id)
    .not("deleted_in_shopify_at", "is", null)
    .select("order_number")
    .maybeSingle()
  if (error || !data) return fail(error ? errorMessage(error) : "Order not found.")
  refresh()
  return { ok: true, message: choice === "delete" ? `${data.order_number} was deleted.` : `${data.order_number} stays in DakghorOS.` }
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
  type Change = Partial<Pick<OrderRow, "payment_status" | "order_status" | "return_state" | "bkash_paid" | "bkash_kept" | "booked" | "shopify_paid_seen" | "refund_due" | "refunded">>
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
  const own = await ownEmails(ctx)
  tellCustomers(ctx)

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
        const result = await pushToShopify(creds, token, o, "cancelled", own, "set by hand in DakghorOS", keep)
        const cancelled = cancelledChange(o, result, keep)
        Object.assign(change, cancelled)
        if (result?.refundProblem) problems.push(`${o.order_number}: ${result.refundProblem}`)
        bkashNotes += bkashNote(o, cancelled.bkash_kept) ?? ""
        if (result?.restocked === "now") await recordOrderStock(ctx, creds, [o.id], "cancel")
      } else {
        if (target && o.order_status !== target) {
          const { creds, token } = await shopify()
          usedShopify = true
          await pushToShopify(creds, token, o, target, own, "set by hand in DakghorOS")
          change.order_status = target
        }
        if (newPayment === "refunded" && o.payment_status === "delivery_paid") {
          // The delivery charge was kept, and is sent back after all.
          const { creds, token } = await shopify()
          usedShopify = true
          if (o.shopify_order_id !== null) await recordBkashRefund(creds, await token(), o.shopify_order_id, Number(o.bkash_kept), !own.has("refund_sent"))
          change.payment_status = "refunded"
          change.bkash_kept = 0
          change.refund_due = Number(o.refund_due) + Number(o.bkash_kept)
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
          Object.assign(change, keepBooked(o))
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
