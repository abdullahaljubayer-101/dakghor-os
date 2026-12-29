import "server-only"

import { trySaveProductCosts } from "@/lib/costs"
import type { BusinessContext, ShopifyCredentials } from "@/lib/dal"
import type { Database, Json, OrderRow } from "@/lib/database.types"
import { eachLimit } from "@/lib/each-limit"
import { fetchOrders, type FetchedOrder } from "@/lib/integrations/shopify"
import { importShopifyOrder } from "@/lib/order-import"
import { itemChanges, recordOrderEdit } from "@/lib/stock"
import { formatTaka, isPaid, keepBooked, LIVE_SOURCES, normalizeBdPhone, orderItems, paymentLabel, type OrderItem } from "@/lib/orders"

type OrderUpdate = Database["public"]["Tables"]["orders"]["Update"]

const OPEN = ["pending", "hold", "processing"] as const
const isOpen = (o: OrderRow) => (OPEN as readonly string[]).includes(o.order_status)
const round = (n: number) => Math.round(n * 100) / 100
const contents = (items: OrderItem[]) => items.map((i) => `${i.variantId ?? i.name}x${i.quantity}`).sort().join()

/** What was changed in Shopify itself since the order came in, or null when both are the same. */
function changesFrom(order: OrderRow, shop: FetchedOrder): { update: OrderUpdate; what: string[] } | null {
  const update: OrderUpdate = {}
  const what: string[] = []
  const wasPaid = Number(order.bkash_paid)
  let total = Number(order.total_amount)

  // Shopify splits a discount over the products, which can leave its total a paisa off the one saved here.
  const samePrice = Math.abs(shop.total - total) <= 0.1
  const edited =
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

  if (isPaid(shop.paymentStatus) && order.payment_status === "unpaid" && !order.shopify_paid_seen) {
    update.payment_status = shop.paymentStatus
    update.shopify_paid_seen = true
    what.push(paymentLabel(shop.paymentStatus))
  } else if (shop.bkashPaid > 0 && wasPaid === 0 && order.payment_status === "unpaid") {
    update.bkash_paid = Math.min(shop.bkashPaid, total)
    what.push(`${formatTaka(shop.bkashPaid)} paid by bKash`)
  }

  // Not paid in Shopify any more (it became more expensive), so a later payment counts again.
  if (order.shopify_paid_seen && !isPaid(shop.paymentStatus)) update.shopify_paid_seen = false

  const contact = {
    customer_name: shop.customerName,
    phone: normalizeBdPhone(shop.phone) ?? shop.phone,
    address: shop.address,
    city: shop.city,
  }
  const moved = (Object.keys(contact) as (keyof typeof contact)[]).filter((k) => contact[k] && contact[k] !== order[k])
  for (const k of moved) update[k] = contact[k]
  if (moved.length) what.push("customer details changed")

  if (shop.customerId !== order.shopify_customer_id) update.shopify_customer_id = shop.customerId

  if (!Object.keys(update).length) return null
  // Steadfast was told the old details, so the order says what to change there.
  if (what.length) Object.assign(update, keepBooked(order))
  return { update, what }
}

/**
 * Takes over what was changed in Shopify itself on orders that aren't finished: paid by bKash, products, price,
 * customer, cancelled. Returns one line per order that changed. `paidOnly` is for the live message about a payment,
 * which also arrives while DakghorOS is still saving a change of its own.
 * `shopifyId` is for live messages: when the order is being changed here at the same moment, it looks again.
 */
export async function refreshOrders(
  ctx: BusinessContext,
  creds: ShopifyCredentials,
  options: { ids?: string[]; shopifyId?: number; paidOnly?: boolean } = {},
  tries = 3,
): Promise<string[]> {
  const { ids, shopifyId, paidOnly = false } = options
  let query = ctx.supabase
    .from("orders")
    .select("*")
    .eq("business_id", ctx.business.id)
    .in("source", LIVE_SOURCES)
    .in("order_status", [...OPEN])
    .not("shopify_order_id", "is", null)
    .or(`changing_until.is.null,changing_until.lt.${new Date().toISOString()}`)
  if (ids) query = query.in("id", ids)
  if (shopifyId) query = query.eq("shopify_order_id", shopifyId)
  const { data: orders, error } = await query.order("shopify_created_at", { ascending: false }).limit(1000)
  if (error) throw error
  if (!orders.length) return []

  const inShopify = await fetchOrders(creds, orders.map((o) => o.shopify_order_id!))
  const changed: string[] = []
  let missed = false
  await eachLimit(orders.filter(isOpen), 6, async (order) => {
    const shop = inShopify.get(order.shopify_order_id!)
    if (!shop) return
    if (shop.cancelled) {
      if (paidOnly || order.order_status === "processing") return // Sync Order Status decides about a booked parcel
      await importShopifyOrder(ctx, creds, shop.shopifyOrderId)
      return void changed.push(`${order.order_number}: cancelled in Shopify`)
    }
    if (paidOnly && (Math.abs(shop.total - Number(order.total_amount)) > 0.1 || !isPaid(shop.paymentStatus))) return
    const found = changesFrom(order, shop)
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
    if (found.update.product_cost === null) await trySaveProductCosts(ctx, creds, order.shopify_order_id!)
    if (found.what.length) changed.push(`${order.order_number}: ${found.what.join(", ")}`)
  })
  if (missed && shopifyId && tries > 1) return refreshOrders(ctx, creds, options, tries - 1)
  return changed.sort()
}
