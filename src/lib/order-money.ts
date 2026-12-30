import "server-only"

import type { BusinessContext, ShopifyCredentials } from "@/lib/dal"
import type { Json } from "@/lib/database.types"
import { eachLimit } from "@/lib/each-limit"
import { writeOrderAmounts, type OrderAmounts } from "@/lib/integrations/shopify-money"

/** Puts the courier fee, what came in and the profit on orders in Shopify where they changed. Returns how many. */
export async function sendOrderMoney(ctx: BusinessContext, creds: ShopifyCredentials, token: string): Promise<number> {
  // Shopify takes about a minute for this many. What is left over comes with the next run.
  const { data, error } = await ctx.supabase
    .from("order_money_to_send")
    .select("order_id, shopify_order_id, wanted, sent")
    .eq("business_id", ctx.business.id)
    .limit(120)
  if (error) throw error
  const byShopifyId = new Map(data.map((o) => [o.shopify_order_id, o]))
  await writeOrderAmounts(
    creds,
    token,
    data.map((o) => ({ shopifyId: o.shopify_order_id, amounts: (o.wanted ?? {}) as OrderAmounts, before: (o.sent ?? {}) as OrderAmounts })),
    (ids) =>
      eachLimit(ids, 6, async (id) => {
        const order = byShopifyId.get(id)!
        const { error: saveError } = await ctx.supabase.from("orders").update({ shopify_money: order.wanted as Json }).eq("id", order.order_id)
        if (saveError) throw saveError
      }),
  )
  return data.length
}
