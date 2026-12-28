import "server-only"

import { randomUUID } from "node:crypto"

import type { BusinessContext, ShopifyCredentials } from "@/lib/dal"
import type { Json, OrderRow } from "@/lib/database.types"
import { eachLimit } from "@/lib/each-limit"
import { getAccessToken } from "@/lib/integrations/shopify"
import {
  adjustStock,
  fetchAllProducts,
  fetchLevels,
  fetchOrderVariants,
  fetchProduct,
  updateVariant,
  type StockReason,
} from "@/lib/integrations/shopify-products"
import { orderItems, type OrderItem } from "@/lib/orders"

/** Copies every product from Shopify, and writes down stock changes nobody told us about. */
export async function syncProducts(ctx: BusinessContext, creds: ShopifyCredentials) {
  const rows = await fetchAllProducts(creds, await getAccessToken(creds))
  // An empty answer would mark the whole shop as deleted.
  if (!rows.length) return { products: 0, changed: 0 }
  const { data, error } = await ctx.supabase.rpc("sync_products", {
    business: ctx.business.id,
    rows: rows as unknown as Json,
    everything: true,
  })
  if (error) throw error
  return { products: rows.length, changed: data ?? 0 }
}

/** One product changed, was added or was deleted in Shopify. */
export async function syncProduct(ctx: BusinessContext, creds: ShopifyCredentials, shopifyProductId: number) {
  const rows = await fetchProduct(creds, await getAccessToken(creds), shopifyProductId)
  if (rows.length) {
    const { error } = await ctx.supabase.rpc("sync_products", { business: ctx.business.id, rows: rows as unknown as Json })
    if (error) throw error
    return rows
  }
  const { error } = await ctx.supabase
    .from("products")
    .update({ status: "deleted" })
    .eq("business_id", ctx.business.id)
    .eq("shopify_product_id", shopifyProductId)
  if (error) throw error
  return rows
}

/** Makes these products' stock match Shopify's. */
export async function settleLevels(ctx: BusinessContext, creds: ShopifyCredentials, inventoryItemIds: number[]) {
  if (!inventoryItemIds.length) return
  const levels = await fetchLevels(creds, await getAccessToken(creds), inventoryItemIds)
  const { error } = await ctx.supabase.rpc("settle_stock", { business: ctx.business.id, levels: levels as unknown as Json })
  if (error) throw error
}

/** How many of each product (by its DakghorOS ID) these orders hold. */
async function orderProducts(ctx: BusinessContext, orders: Pick<OrderRow, "id" | "items">[]) {
  const lines = orders.flatMap((o) =>
    orderItems(o).flatMap((i) => (i.variantId ? [{ order: o.id, variant: i.variantId, quantity: i.quantity }] : [])),
  )
  if (!lines.length) return []
  const { data, error } = await ctx.supabase
    .from("products")
    .select("id, shopify_variant_id, inventory_item_id")
    .eq("business_id", ctx.business.id)
    .in("shopify_variant_id", [...new Set(lines.map((l) => l.variant))])
  if (error) throw error
  const byVariant = new Map(data.map((p) => [p.shopify_variant_id, p]))
  return lines.flatMap((l) => {
    const product = byVariant.get(l.variant)
    return product ? [{ ...l, product }] : []
  })
}

/**
 * Writes down stock that Shopify already changed because of an order: sold, or cancelled before it was sent.
 * Never gets in the way of the order itself; the nightly check corrects the stock if this fails.
 */
export async function recordOrderStock(
  ctx: BusinessContext,
  creds: ShopifyCredentials,
  orderIds: string[],
  kind: "sale" | "cancel",
): Promise<void> {
  if (!orderIds.length) return
  try {
    const { data: orders, error } = await ctx.supabase.from("orders").select("id, items").in("id", orderIds)
    if (error) throw error
    const lines = await orderProducts(ctx, orders)
    if (!lines.length) return
    const { error: saveError } = await ctx.supabase.rpc("record_stock", {
      business: ctx.business.id,
      batch_id: randomUUID(),
      moves: lines.map((l) => ({
        product_id: l.product.id,
        change: kind === "sale" ? -l.quantity : l.quantity,
        kind,
        order_id: l.order,
      })),
    })
    if (saveError) throw saveError
    await settleLevels(ctx, creds, [...new Set(lines.map((l) => l.product.inventory_item_id))])
  } catch (e) {
    console.error("[order stock]", e)
  }
}

/** How many more (or fewer) of each Shopify variant there are in `after`. */
export function itemChanges(before: OrderItem[], after: OrderItem[]): Map<number, number> {
  const changes = new Map<number, number>()
  const count = (items: OrderItem[], sign: 1 | -1) => {
    for (const i of items) if (i.variantId) changes.set(i.variantId, (changes.get(i.variantId) ?? 0) + sign * i.quantity)
  }
  count(before, -1)
  count(after, 1)
  return changes
}

/**
 * An order's products changed, and Shopify already moved the stock. `changes` says how many more (or fewer) of each
 * Shopify variant the order has. Returns by how much its product cost changes, or null if a cost isn't known.
 */
export async function recordOrderEdit(
  ctx: BusinessContext,
  creds: ShopifyCredentials,
  orderId: string,
  changes: Map<number, number>,
): Promise<number | null> {
  const wanted = [...changes].filter(([, n]) => n !== 0)
  if (!wanted.length) return 0
  const [{ data: products, error }, { data: earlier, error: movesError }] = await Promise.all([
    ctx.supabase
      .from("products")
      .select("id, shopify_variant_id, inventory_item_id, cost")
      .eq("business_id", ctx.business.id)
      .in("shopify_variant_id", wanted.map(([variant]) => variant)),
    ctx.supabase
      .from("stock_moves")
      .select("product_id, unit_cost")
      .eq("order_id", orderId)
      .in("kind", ["sale", "edit"])
      .order("created_at", { ascending: false }),
  ])
  if (error) throw error
  if (movesError) throw movesError
  let cost: number | null = 0
  const moves = []
  for (const [variant, more] of wanted) {
    const product = products.find((p) => p.shopify_variant_id === variant)
    if (product) moves.push({ product_id: product.id, change: -more, kind: "edit", order_id: orderId })
    // A product that comes out takes the cost it went in with.
    const each: number | null | undefined =
      (more < 0 ? earlier.find((m) => m.product_id === product?.id)?.unit_cost : null) ?? product?.cost
    cost = cost === null || each == null ? null : cost + more * Number(each)
  }
  if (moves.length) {
    const { error: saveError } = await ctx.supabase.rpc("record_stock", {
      business: ctx.business.id,
      batch_id: randomUUID(),
      moves,
    })
    if (saveError) throw saveError
    await settleLevels(ctx, creds, products.map((p) => p.inventory_item_id))
  }
  return cost
}

export interface StockMove {
  product_id: string
  change: number
  kind: "return" | "damaged" | "lost" | "count"
  order_id?: string
  note?: string | null
}

async function undo(ctx: BusinessContext, batch: string) {
  const { error } = await ctx.supabase.rpc("undo_stock", { batch_id: batch })
  if (error) console.error("[undo stock]", batch, error)
}

/** Changes stock here and in Shopify, or in neither. */
export async function changeStock(ctx: BusinessContext, creds: ShopifyCredentials, moves: StockMove[], reason: StockReason) {
  const wanted = moves.filter((m) => m.change !== 0)
  if (!wanted.length) return
  const { data: products, error } = await ctx.supabase
    .from("products")
    .select("id, inventory_item_id")
    .in("id", [...new Set(wanted.map((m) => m.product_id))])
  if (error) throw error
  const batch = randomUUID()
  const { error: saveError } = await ctx.supabase.rpc("record_stock", {
    business: ctx.business.id,
    batch_id: batch,
    moves: wanted as unknown as Json,
  })
  if (saveError) throw saveError
  try {
    const changes = products
      .map((p) => ({
        inventoryItemId: p.inventory_item_id,
        delta: wanted.filter((m) => m.product_id === p.id).reduce((t, m) => t + m.change, 0),
      }))
      .filter((c) => c.delta !== 0)
    await adjustStock(creds, await getAccessToken(creds), changes, reason, batch)
  } catch (e) {
    await undo(ctx, batch)
    throw e
  }
}

/** Products of a purchase arrived: adds them to the stock and moves each product's cost to the new average. */
export async function receivePurchase(
  ctx: BusinessContext,
  creds: ShopifyCredentials,
  purchaseId: string,
  lines: { item_id: string; quantity: number }[],
) {
  const token = await getAccessToken(creds)
  const batch = randomUUID()
  const { error } = await ctx.supabase.rpc("receive_purchase", { purchase: purchaseId, batch_id: batch, lines })
  if (error) throw error

  const { data: moves, error: readError } = await ctx.supabase
    .from("stock_moves")
    .select("change, old_cost, products(shopify_product_id, shopify_variant_id, inventory_item_id, cost)")
    .eq("batch", batch)
  if (readError) {
    await undo(ctx, batch)
    throw readError
  }
  const products = moves.map((m) => ({ ...m.products!, old_cost: m.old_cost, arrived: m.change }))
  const repriced = products.filter((p) => p.cost !== p.old_cost)
  try {
    // The cost goes first: a message from Shopify about the stock would otherwise bring the old cost back.
    await eachLimit(repriced, 4, (p) =>
      updateVariant(creds, token, p.shopify_product_id, p.shopify_variant_id, { cost: p.cost }),
    )
    await adjustStock(
      creds,
      token,
      products.map((p) => ({ inventoryItemId: p.inventory_item_id, delta: p.arrived })),
      "received",
      batch,
    )
  } catch (e) {
    await undo(ctx, batch)
    await eachLimit(repriced, 4, (p) =>
      updateVariant(creds, token, p.shopify_product_id, p.shopify_variant_id, { cost: p.old_cost }).catch((x) =>
        console.error("[restore cost]", x),
      ),
    )
    throw e
  }
}

/** Older orders were saved without saying which product each line is. Asks Shopify and fills it in. */
export async function linkOrderItems(ctx: BusinessContext, creds: ShopifyCredentials): Promise<number> {
  const { data: orders, error } = await ctx.supabase
    .from("orders")
    .select("id, shopify_order_id, items")
    .eq("business_id", ctx.business.id)
    .eq("items_linked", false)
    .not("shopify_order_id", "is", null)
    .limit(1000)
  if (error) throw error
  if (!orders.length) return 0
  const token = await getAccessToken(creds)
  for (let i = 0; i < orders.length; i += 25) {
    const batch = orders.slice(i, i + 25)
    const variants = await fetchOrderVariants(creds, token, batch.map((o) => o.shopify_order_id!))
    await eachLimit(batch, 10, async (order) => {
      const byName = variants.get(order.shopify_order_id!)
      if (!byName) return
      const items = orderItems(order).map((item) => ({ ...item, variantId: byName.get(item.name) ?? null }))
      const { error: saveError } = await ctx.supabase
        .from("orders")
        .update({ items: items as unknown as Json, items_linked: true })
        .eq("id", order.id)
      if (saveError) throw saveError
    })
  }
  return orders.length
}
