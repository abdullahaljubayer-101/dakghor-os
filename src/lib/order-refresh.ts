import "server-only"

import { trySaveProductCosts } from "@/lib/costs"
import type { BusinessContext, ShopifyCredentials } from "@/lib/dal"
import type { Database, Json, OrderRow } from "@/lib/database.types"
import { eachLimit } from "@/lib/each-limit"
import { allOrderIds, changedOrderIds, fetchOrders, wasRestocked, type FetchedOrder } from "@/lib/integrations/shopify"
import { itemChanges, recordOrderEdit } from "@/lib/stock"
import { formatTaka, isOldOrder, isPaid, keepBooked, LIVE_SOURCES, normalizeBdPhone, orderItems, orderLabel, paymentLabel, type OrderItem } from "@/lib/orders"

type OrderUpdate = Database["public"]["Tables"]["orders"]["Update"]

const OPEN = ["pending", "hold", "processing"] as const
const isOpen = (o: OrderRow) => (OPEN as readonly string[]).includes(o.order_status)
/** The courier has it (or was asked to come), so from then on Steadfast decides what happens to the order. */
const isBooked = (o: OrderRow) => Boolean(o.sent_to_steadfast_at || o.steadfast_consignment_id)
const round = (n: number) => Math.round(n * 100) / 100
const contents = (items: OrderItem[]) => items.map((i) => `${i.variantId ?? i.name}x${i.quantity}`).sort().join()

/** Money Shopify refunded that isn't written down here as sent back. */
function refundedMore(order: OrderRow, shop: FetchedOrder, paid = Number(order.bkash_paid), total = Number(order.total_amount)) {
  const cameIn = order.order_status === "complete" && order.payment_status !== "unpaid" ? total : paid
  const more = round(cameIn - shop.netPaid - Number(order.refunded) - Number(order.refund_replaced))
  return more > 0.1 ? more : 0
}

/** Name, phone, address, email, note and customer account, where Shopify says something else. */
function detailsFrom(order: OrderRow, shop: FetchedOrder): { update: OrderUpdate; what: string[] } {
  const update: OrderUpdate = {}
  const what: string[] = []
  const contact = {
    customer_name: shop.customerName,
    phone: normalizeBdPhone(shop.phone) ?? shop.phone,
    address: shop.address,
    city: shop.city,
  }
  const moved = (Object.keys(contact) as (keyof typeof contact)[]).filter((k) => contact[k] && contact[k] !== order[k])
  for (const k of moved) update[k] = contact[k]
  // Unlike the address, these two can be emptied.
  if ((shop.email ?? "") !== (order.email?.trim() ?? "")) update.email = shop.email
  if ((shop.customerNote ?? "") !== (order.customer_note?.trim() ?? "")) update.customer_note = shop.customerNote
  if (moved.length || "email" in update) what.push("customer details changed")
  if ("customer_note" in update) what.push("note changed")
  if (shop.customerId !== order.shopify_customer_id) update.shopify_customer_id = shop.customerId
  return { update, what }
}

/** What was changed in Shopify itself since the order came in, or null when both are the same. */
function changesFrom(order: OrderRow, shop: FetchedOrder): { update: OrderUpdate; what: string[] } | null {
  const update: OrderUpdate = {}
  const what: string[] = []
  const wasPaid = Number(order.bkash_paid)
  let total = Number(order.total_amount)
  const cancelled = order.order_status === "cancelled"
  const delivered = order.order_status === "complete"
  const refunded = shop.paymentStatus === "refunded" || shop.paymentStatus === "partially_refunded"

  // Shopify splits a discount over the products, which can leave its total a paisa off the one saved here.
  const samePrice = Math.abs(shop.total - total) <= 0.1
  // What came back after the delivery is a refund (below); the order itself stays what was sold.
  const canBeEdited = !cancelled && (!delivered || (!refunded && shop.total > total + 0.1))
  const edited =
    canBeEdited &&
    shop.items.length > 0 &&
    (contents(shop.items) !== contents(orderItems(order)) || !samePrice || shop.deliveryCharge !== Number(order.delivery_charge))
  if (edited) {
    if (!samePrice) total = shop.total
    const gross = shop.items.reduce((t, i) => t + i.quantity * i.unitPrice, 0)
    const subtotal = total - shop.deliveryCharge + Number(order.discount)
    const freeDelivery = shop.deliveryCharge === 0 ? (shop.usualDelivery ?? 0) : 0
    Object.assign(update, {
      items: shop.items as unknown as Json,
      items_linked: true,
      total_amount: total,
      delivery_charge: shop.deliveryCharge,
      shopify_discount: round(freeDelivery + Math.max(0, gross - subtotal)),
      product_cost: null, // worked out again from the new products
    } satisfies OrderUpdate)
    if (shop.deliveryCharge !== Number(order.delivery_charge)) update.shipping_title = shop.shippingTitle
    if (shop.usualDelivery) update.usual_delivery = shop.usualDelivery
    what.push(`products or price changed, total ${formatTaka(total)}`)
    if (wasPaid > 0 && total > 0) {
      // The same as an edit made here: the rider collects what is missing, or the difference is sent back.
      update.payment_status = wasPaid >= total ? "paid_bkash" : "unpaid"
      update.bkash_paid = Math.min(wasPaid, total)
      if (wasPaid > total) update.refund_due = round(Number(order.refund_due) + wasPaid - total)
      if (wasPaid > total) what.push(`send ${formatTaka(wasPaid - total)} back by bKash`)
    }
  }

  if (!cancelled && isPaid(shop.paymentStatus) && order.payment_status === "unpaid" && !order.shopify_paid_seen) {
    // Part came in by bKash before, and the rider brought the rest.
    update.payment_status = delivered && wasPaid > 0 ? "paid_cod" : shop.paymentStatus
    update.shopify_paid_seen = true
    what.push(paymentLabel(update.payment_status))
  } else if (!cancelled && shop.bkashPaid > 0 && wasPaid === 0 && order.payment_status === "unpaid") {
    update.bkash_paid = Math.min(shop.bkashPaid, total)
    what.push(`${formatTaka(shop.bkashPaid)} paid by bKash`)
  }

  // Not paid in Shopify any more (it became more expensive), so a later payment counts again.
  if (isOpen(order) && order.shopify_paid_seen && !isPaid(shop.paymentStatus)) update.shopify_paid_seen = false

  if (delivered && refunded) {
    // Money sent back because the order became cheaper before it was delivered is already out of its total.
    const more = refundedMore(order, shop)
    if (more) {
      update.refunded = round(Number(order.refunded) + more)
      update.refund_due = round(Number(order.refund_due) + more)
      what.push(`refunded, send ${formatTaka(more)} back by bKash`)
    }
    if ((more || Number(order.refunded)) && isPaid(order.payment_status)) update.payment_status = shop.paymentStatus
  } else if (cancelled && refunded && isPaid(order.payment_status) && wasPaid > 0) {
    // Cancelled first, refunded later.
    Object.assign(update, { payment_status: "refunded", bkash_kept: 0, refund_due: wasPaid } satisfies OrderUpdate)
    what.push(`refunded, send ${formatTaka(wasPaid)} back by bKash`)
  }

  if (isOpen(order)) {
    // Cancel it, or let the rider collect the money? The Dashboard asks.
    const paid = Number(update.bkash_paid ?? order.bkash_paid)
    const asked = refunded && paid > 0 ? refundedMore(order, shop, paid) : 0
    if (asked !== Number(order.refund_asked)) update.refund_asked = asked
    if (asked > Number(order.refund_asked)) what.push(`${formatTaka(asked)} refunded, see the Dashboard`)
  }

  if (!cancelled && !isBooked(order) && shop.orderStatus && shop.orderStatus !== order.order_status) {
    update.order_status = shop.orderStatus
    what.push(`now ${orderLabel(shop.orderStatus)}`)
  }

  const details = detailsFrom(order, shop)
  Object.assign(update, details.update)
  what.push(...details.what)

  if (!Object.keys(update).length) return null
  // Steadfast was told the old details, so the order says what to change there.
  if (what.length) Object.assign(update, keepBooked(order))
  return { update, what }
}

/** What an order that was cancelled in Shopify becomes here, or null when that isn't decided yet. */
async function cancelledFrom(creds: ShopifyCredentials, order: OrderRow, shop: FetchedOrder): Promise<OrderUpdate | null> {
  const wasPaid = Number(order.bkash_paid)
  const payment = shop.paymentStatus === "unpaid" ? "voided" : shop.paymentStatus
  const refunded = payment === "refunded" || payment === "partially_refunded"
  if (order.order_status === "complete") {
    // Delivered, and taken back after that.
    const more = refunded ? refundedMore(order, shop) : 0
    return {
      order_status: "cancelled",
      payment_status: payment,
      refunded: Number(order.refunded) + more,
      refund_due: round(Number(order.refund_due) + more),
      bkash_kept: refunded ? 0 : wasPaid,
      return_state: isBooked(order) && !(await wasRestocked(creds, shop.shopifyOrderId)) ? "waiting" : null,
    }
  }
  if (isBooked(order)) return null // the parcel is on its way: Sync Order Status decides
  // Whether its products went back into stock was chosen in Shopify, and comes in with the stock change itself.
  return {
    order_status: "cancelled",
    payment_status: payment,
    ...(refunded && wasPaid > 0 ? { refund_due: round(Number(order.refund_due) + Math.max(0, wasPaid - Number(order.refunded) - shop.netPaid)), refunded: 0 } : {}),
  }
}

/**
 * Shopify doesn't have the order any more. It goes here too, unless there is money or a parcel in it: then the
 * Dashboard asks what to do.
 */
async function removeDeleted(ctx: BusinessContext, order: OrderRow): Promise<string | null> {
  if (order.deleted_in_shopify_at) return null
  const count = async (table: "finance_entries" | "steadfast_payout_items") => {
    const { count, error } = await ctx.supabase.from(table).select("id", { count: "exact", head: true }).eq("order_id", order.id)
    if (error) throw error
    return count ?? 0
  }
  const matters =
    isBooked(order) ||
    order.order_status === "complete" ||
    Number(order.bkash_paid) > 0 ||
    Number(order.refund_due) > 0 ||
    (await count("finance_entries")) > 0 ||
    (await count("steadfast_payout_items")) > 0
  const { error } = matters
    ? await ctx.supabase.from("orders").update({ deleted_in_shopify_at: new Date().toISOString() }).eq("id", order.id)
    : await ctx.supabase.from("orders").delete().eq("id", order.id)
  if (error) throw error
  return `${order.order_number}: deleted in Shopify${matters ? ", see the Dashboard" : ""}`
}

/** More orders missing at once than anybody deletes by hand: something is wrong with the connection, so touch nothing. */
const MAX_MISSING = 5

/** Orders changed in Shopify in the last days, finished ones too, and orders deleted there. For the nightly check. */
export async function refreshFinishedOrders(ctx: BusinessContext, creds: ShopifyCredentials): Promise<string[]> {
  const known: number[] = []
  const live = new Set<number>()
  for (let from = 0; ; from += 1000) {
    const { data, error } = await ctx.supabase
      .from("orders")
      .select("shopify_order_id, source")
      .eq("business_id", ctx.business.id)
      .not("shopify_order_id", "is", null)
      .is("deleted_in_shopify_at", null)
      .order("id")
      .range(from, from + 999)
    if (error) throw error
    known.push(...data.map((o) => o.shopify_order_id!))
    for (const o of data) if (!isOldOrder(o)) live.add(o.shopify_order_id!)
    if (data.length < 1000) break
  }
  const inShopify = await allOrderIds(creds, known.length)
  const there = inShopify && new Set(inShopify)
  const missing = there ? known.filter((id) => !there.has(id)) : []
  if (missing.length > MAX_MISSING) throw new Error(`Shopify doesn't show ${missing.length} orders DakghorOS has. Nothing was removed.`)

  const recent = (await changedOrderIds(creds, new Date(Date.now() - 3 * 24 * 60 * 60 * 1000))).filter((id) => live.has(id))
  const ids = [...new Set([...recent, ...missing])]
  const changed: string[] = []
  for (let i = 0; i < ids.length; i += 100) changed.push(...(await refreshOrders(ctx, creds, { shopifyIds: ids.slice(i, i + 100) })))
  return changed
}

/**
 * Takes over what was changed in Shopify itself: status, payment, products, price, customer, note, cancelled, refunded,
 * deleted. Looks at orders that aren't finished, or at `shopifyIds` whatever their status. Returns one line per order
 * that changed. `paidOnly` is for the live message about a payment, which also arrives while DakghorOS is still saving
 * a change of its own. When one of `shopifyIds` is being changed here at the same moment, it looks again.
 */
export async function refreshOrders(
  ctx: BusinessContext,
  creds: ShopifyCredentials,
  options: { ids?: string[]; shopifyIds?: number[]; paidOnly?: boolean } = {},
  tries = 3,
): Promise<string[]> {
  const { ids, shopifyIds, paidOnly = false } = options
  let query = ctx.supabase
    .from("orders")
    .select("*")
    .eq("business_id", ctx.business.id)
    .not("shopify_order_id", "is", null)
    .or(`changing_until.is.null,changing_until.lt.${new Date().toISOString()}`)
  if (ids) query = query.in("id", ids)
  query = shopifyIds ? query.in("shopify_order_id", shopifyIds) : query.in("source", LIVE_SOURCES).in("order_status", [...OPEN])
  const { data: orders, error } = await query.order("shopify_created_at", { ascending: false }).limit(1000)
  if (error) throw error
  if (!orders.length) return []

  const inShopify = await fetchOrders(creds, orders.map((o) => o.shopify_order_id!))
  const changed: string[] = []
  let missed = false
  const gone = orders.filter((o) => !inShopify.has(o.shopify_order_id!))
  if (gone.length > MAX_MISSING) throw new Error(`Shopify doesn't show ${gone.length} orders DakghorOS has. Nothing was changed.`)
  await eachLimit(orders, 6, async (order) => {
    const shop = inShopify.get(order.shopify_order_id!)
    if (!shop) {
      const line = paidOnly ? null : await removeDeleted(ctx, order)
      return void (line && changed.push(line))
    }
    if (paidOnly) {
      if (isOldOrder(order)) return
      if (shop.cancelled || order.order_status === "cancelled" || !isPaid(shop.paymentStatus)) return
      if (Math.abs(shop.total - Number(order.total_amount)) > 0.1) return
    }
    let found: ReturnType<typeof changesFrom>
    if (isOldOrder(order)) {
      // Finished long ago, so only who it was for can still change.
      found = detailsFrom(order, shop)
      if (!Object.keys(found.update).length) return
    } else if (shop.cancelled && order.order_status !== "cancelled") {
      const update = await cancelledFrom(creds, order, shop)
      found = update && { update, what: ["cancelled in Shopify"] }
    } else found = changesFrom(order, shop)
    if (!found) return
    const { data, error: saveError } = await ctx.supabase
      .from("orders")
      .update(found.update)
      .eq("id", order.id)
      // Changed here in the meantime: leave it for the next time.
      .eq("updated_at", order.updated_at)
      .select("id")
    if (saveError) throw saveError
    if (!data.length) return void (missed = true)
    if (found.update.items) {
      // Shopify already moved the stock. This says which order it was for; the nightly check corrects what fails.
      try {
        await recordOrderEdit(ctx, creds, order.id, itemChanges(orderItems(order), shop.items))
      } catch (e) {
        console.error("[order edit stock]", e)
      }
    }
    if (found.update.refunded && found.update.order_status !== "cancelled") {
      // Products that came back aren't a cost of this order any more.
      if (await wasRestocked(creds, shop.shopifyOrderId)) {
        await ctx.supabase.from("orders").update({ product_cost: null }).eq("id", order.id)
        await trySaveProductCosts(ctx, creds, order.shopify_order_id!)
      }
    }
    if (found.update.product_cost === null) await trySaveProductCosts(ctx, creds, order.shopify_order_id!)
    if (found.what.length) changed.push(`${order.order_number}: ${found.what.join(", ")}`)
  })
  if (missed && shopifyIds && tries > 1) return refreshOrders(ctx, creds, options, tries - 1)
  return changed.sort()
}
