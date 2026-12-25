import "server-only"

import { trySaveProductCosts } from "@/lib/costs"
import type { BusinessContext, ShopifyCredentials } from "@/lib/dal"
import type { OrderRow, OrderStatus } from "@/lib/database.types"
import { fetchOrder, fetchOrdersSince, type FetchedOrder } from "@/lib/integrations/shopify"
import { normalizeBdPhone } from "@/lib/orders"

/** Adds Shopify orders DakghorOS doesn't have yet. Ones it has are left untouched (their statuses are yours). */
async function addOrders(ctx: BusinessContext, orders: FetchedOrder[]): Promise<number> {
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
  const { data, error } = await ctx.supabase
    .from("orders")
    .upsert(rows, { onConflict: "business_id,shopify_order_id", ignoreDuplicates: true })
    .select("id")
  if (error) throw error
  return data?.length ?? 0
}

/** Fetches every order placed since the last fetch. On an error, `added` says how many got in before it. */
export async function importNewOrders(
  ctx: BusinessContext,
  creds: ShopifyCredentials,
): Promise<{ added: number; error?: unknown }> {
  let added = 0
  try {
    await fetchOrdersSince(creds, ctx.business.shopify_last_order_created_at, async (orders) => {
      added += await addOrders(ctx, orders)
      // Remember how far we got, so the next fetch only asks for newer orders.
      const newest = orders.reduce((max, o) => (o.createdAt > max ? o.createdAt : max), orders[0].createdAt)
      const { error } = await ctx.supabase
        .from("businesses")
        .update({ shopify_last_order_created_at: newest })
        .eq("id", ctx.business.id)
      if (error) throw error
    })
    await trySaveProductCosts(ctx, creds)
    return { added }
  } catch (error) {
    return { added, error }
  }
}

/**
 * Shopify told us an order was placed or cancelled: adds it, or marks it Cancelled if it isn't booked with
 * the courier yet. A booked parcel is already on its way, so Sync Order Status decides that one.
 * Reads the order from Shopify instead of trusting the message, so repeated or late messages do no harm.
 */
export async function importShopifyOrder(
  ctx: BusinessContext,
  creds: ShopifyCredentials,
  shopifyOrderId: number,
): Promise<void> {
  const order = await fetchOrder(creds, shopifyOrderId)
  if (!order) return
  const added = await addOrders(ctx, [order])
  if (added) await trySaveProductCosts(ctx, creds, shopifyOrderId)
  if (added || !order.cancelled) return
  const { error } = await ctx.supabase
    .from("orders")
    .update({
      order_status: "cancelled",
      payment_status: order.paymentStatus === "unpaid" ? "voided" : order.paymentStatus,
    })
    .eq("business_id", ctx.business.id)
    .eq("shopify_order_id", shopifyOrderId)
    .in("order_status", ["pending", "hold"])
    .is("sent_to_steadfast_at", null)
    .is("steadfast_consignment_id", null)
  if (error) throw error
}
