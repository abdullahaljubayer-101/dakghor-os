import "server-only"

import { syncCustomers } from "@/lib/customers"
import { getShopifyCredentials, type ShopifyCredentials } from "@/lib/dal"
import { ensureWebhooks } from "@/lib/integrations/shopify"
import { importNewOrders } from "@/lib/order-import"
import { refreshFinishedOrders, refreshOrders } from "@/lib/order-refresh"
import { linkOrderItems, syncProducts } from "@/lib/stock"

import { jobContext, recordRun } from "./context"

/** Asks Shopify to tell DakghorOS about changes right away. Only for the live site: Shopify can't reach the others. */
export async function turnOnLiveUpdates(creds: ShopifyCredentials): Promise<string[]> {
  const host = process.env.VERCEL_ENV === "production" ? process.env.VERCEL_PROJECT_PRODUCTION_URL : null
  return host ? ensureWebhooks(creds, `https://${host}/api/webhooks/shopify`) : []
}

/** Daily safety net: picks up any order, customer, product or stock change a webhook missed, and puts the webhooks back if Shopify dropped them. */
export async function runShopifyCheck(): Promise<{ ok: boolean; message: string }> {
  const ctx = await jobContext()
  const creds = await getShopifyCredentials(ctx)
  if (!creds) return { ok: true, message: "Shopify is not connected." }
  try {
    const { added, error } = await importNewOrders(ctx, creds)
    if (error) throw error
    const updated = [...(await refreshOrders(ctx, creds)), ...(await refreshFinishedOrders(ctx, creds))]
    const { products, changed } = await syncProducts(ctx, creds)
    await linkOrderItems(ctx, creds)
    const { customers } = await syncCustomers(ctx, creds)
    const topics = await turnOnLiveUpdates(creds)
    const message =
      (added ? `Added ${added} missed order${added === 1 ? "" : "s"}.` : "No missed orders.") +
      (updated.length ? ` Changed in Shopify: ${updated.slice(0, 10).join("; ")}.` : "") +
      ` Checked ${products} products` + (changed ? `, stock corrected on ${changed}.` : ".") +
      ` ${customers} customers are the same as in Shopify.` +
      (topics.length ? " Live updates from Shopify were turned on." : "")
    await recordRun(ctx, { job: "shopify", ok: true, message })
    return { ok: true, message }
  } catch (e) {
    console.error("[shopify check]", e)
    const message = e instanceof Error ? e.message : ((e as { message?: string })?.message ?? "Unknown error")
    await recordRun(ctx, { job: "shopify", ok: false, message })
    return { ok: false, message }
  }
}
