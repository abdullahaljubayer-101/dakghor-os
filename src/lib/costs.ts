import "server-only"

import type { BusinessContext, ShopifyCredentials } from "@/lib/dal"
import { eachLimit } from "@/lib/each-limit"
import { fetchProductCosts, getAccessToken } from "@/lib/integrations/shopify"
import { LIVE_SOURCES } from "@/lib/orders"

const BATCH = 25

/**
 * Saves what the products in each order cost, once. A later price change in Shopify doesn't touch orders that
 * already have their cost, so old profits stay as they were. Orders with a product that has no cost are tried
 * again next time. Old orders are left out: today's cost isn't what their products cost then. Pass one Shopify order ID to do just that order.
 */
export async function saveProductCosts(
  ctx: BusinessContext,
  creds: ShopifyCredentials,
  onlyOrder?: number,
): Promise<number> {
  const orders: { id: string; shopify_order_id: number | null }[] = []
  for (let from = 0; ; from += 1000) {
    let query = ctx.supabase
      .from("orders")
      .select("id, shopify_order_id")
      .eq("business_id", ctx.business.id)
      .in("source", LIVE_SOURCES)
      .is("product_cost", null)
      .neq("order_status", "cancelled")
      .not("shopify_order_id", "is", null)
    if (onlyOrder) query = query.eq("shopify_order_id", onlyOrder)
    const { data, error } = await query.order("id").range(from, from + 999)
    if (error) throw error
    orders.push(...data)
    if (data.length < 1000) break
  }
  if (!orders.length) return 0

  const token = await getAccessToken(creds)
  let saved = 0
  for (let i = 0; i < orders.length; i += BATCH) {
    const batch = orders.slice(i, i + BATCH)
    const costs = await fetchProductCosts(creds, token, batch.map((o) => o.shopify_order_id!))
    await eachLimit(batch, 10, async (order) => {
      const cost = costs.get(order.shopify_order_id!)
      if (cost == null) return
      const { error } = await ctx.supabase.from("orders").update({ product_cost: cost }).eq("id", order.id)
      if (error) throw error
      saved++
    })
  }
  return saved
}

/** The same, for places where a missing cost must never get in the way of the order itself. */
export async function trySaveProductCosts(
  ctx: BusinessContext,
  creds: ShopifyCredentials,
  onlyOrder?: number,
): Promise<void> {
  try {
    await saveProductCosts(ctx, creds, onlyOrder)
  } catch (e) {
    console.error("[product costs]", e)
  }
}
