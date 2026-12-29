import "server-only"

import type { BusinessContext, ShopifyCredentials } from "@/lib/dal"
import type { Json } from "@/lib/database.types"
import { eachLimit } from "@/lib/each-limit"
import { getAccessToken } from "@/lib/integrations/shopify"
import { fetchAllCustomers, fetchCustomer, fetchOrderCustomers, type FetchedCustomer } from "@/lib/integrations/shopify-customers"

// The customer list is a copy of Shopify's. Changes made here go to Shopify first and are then read back.

const PAGE = 500

async function saveRows(ctx: BusinessContext, customers: FetchedCustomer[]) {
  for (let i = 0; i < customers.length; i += PAGE) {
    const { error } = await ctx.supabase.from("customers").upsert(
      customers.slice(i, i + PAGE).map((c) => ({
        business_id: ctx.business.id,
        shopify_customer_id: c.shopifyId,
        name: c.name,
        email: c.email,
        phone: c.phone,
        address: c.address,
        city: c.city,
        address_phone: c.addressPhone,
        note: c.note,
        tags: c.tags,
        email_marketing: c.emailMarketing,
        sms_marketing: c.smsMarketing,
        shopify_created_at: c.createdAt,
      })),
      { onConflict: "business_id,shopify_customer_id" },
    )
    if (error) throw error
  }
}

/** Copies one customer from Shopify, or takes them off the list when Shopify doesn't have them any more. */
export async function syncCustomer(ctx: BusinessContext, creds: ShopifyCredentials, shopifyId: number, token?: string) {
  const customer = await fetchCustomer(creds, token ?? (await getAccessToken(creds)), shopifyId)
  if (customer) return saveRows(ctx, [customer])
  const { error } = await ctx.supabase
    .from("customers")
    .delete()
    .eq("business_id", ctx.business.id)
    .eq("shopify_customer_id", shopifyId)
  if (error) throw error
}

/** Two customers were merged in Shopify: the orders of one now belong to the other. */
export async function mergeCustomers(ctx: BusinessContext, creds: ShopifyCredentials, keptId: number, goneId: number) {
  await syncCustomer(ctx, creds, keptId)
  const { error } = await ctx.supabase
    .from("orders")
    .update({ shopify_customer_id: keptId })
    .eq("business_id", ctx.business.id)
    .eq("shopify_customer_id", goneId)
  if (error) throw error
  await syncCustomer(ctx, creds, goneId)
}

/** Makes the whole list, and which customer each order belongs to, the same as in Shopify. */
export async function syncCustomers(ctx: BusinessContext, creds: ShopifyCredentials) {
  const token = await getAccessToken(creds)
  const [customers, links] = await Promise.all([fetchAllCustomers(creds, token), fetchOrderCustomers(creds, token)])
  await saveRows(ctx, customers)

  // Looked up one by one before they go: a customer who came in just now isn't in the list read above.
  const inShopify = new Set(customers.map((c) => c.shopifyId))
  const gone: number[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await ctx.supabase
      .from("customers")
      .select("shopify_customer_id")
      .eq("business_id", ctx.business.id)
      .order("shopify_customer_id")
      .range(from, from + 999)
    if (error) throw error
    gone.push(...data.map((c) => c.shopify_customer_id).filter((id) => !inShopify.has(id)))
    if (data.length < 1000) break
  }
  await eachLimit(gone, 4, (id) => syncCustomer(ctx, creds, id, token))

  let linked = 0
  for (let i = 0; i < links.length; i += 2000) {
    const { data, error } = await ctx.supabase.rpc("link_order_customers", {
      business: ctx.business.id,
      links: links.slice(i, i + 2000) as unknown as Json,
    })
    if (error) throw error
    linked += data ?? 0
  }
  return { customers: customers.length, linked }
}
