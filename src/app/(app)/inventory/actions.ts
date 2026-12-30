"use server"

import { refresh, revalidatePath } from "next/cache"
import { z } from "zod"

import type { ActionResult } from "@/app/(app)/orders/actions"
import { getShopifyCredentials, requireBusiness, type SessionContext, type ShopifyCredentials } from "@/lib/dal"
import { eachLimit } from "@/lib/each-limit"
import { formatDay, todayDhaka } from "@/lib/finance"
import { getAccessToken, ShopifyError } from "@/lib/integrations/shopify"
import { collectionGid } from "@/lib/integrations/shopify-collections"
import {
  createProduct,
  orderPhotos,
  removePhotos,
  STAGED_PHOTO,
  updateProduct,
  updateVariant,
  uploadPhoto,
} from "@/lib/integrations/shopify-products"
import { textToHtml } from "@/lib/inventory"
import { orderItems } from "@/lib/orders"
import { changeStock, linkOrderItems, receivePurchase, syncProduct, syncProducts, type StockMove } from "@/lib/stock"

const fail = (message: string, details?: string[]): ActionResult => ({ ok: false, message, details })

function errorMessage(e: unknown): string {
  if (e instanceof ShopifyError) return e.message
  const { code, message } = (e ?? {}) as { code?: string; message?: string }
  if (code === "P0001" && message) return message // raised on purpose by our own database functions
  console.error(e)
  return "Something went wrong. Please try again."
}

/** Everything here also changes Shopify, so it needs the connection. */
async function shop(): Promise<{ ctx: SessionContext; creds: ShopifyCredentials } | null> {
  const ctx = await requireBusiness()
  const creds = await getShopifyCredentials(ctx)
  return creds ? { ctx, creds } : null
}
const NOT_CONNECTED = "Connect Shopify in Settings first."

const amount = (what: string) =>
  z.number(`Enter the ${what}.`).min(0, `The ${what} can't be negative.`).max(9_999_999, `The ${what} is too big.`).multipleOf(0.01, "Use at most 2 decimals.")
const count = (what: string) => z.number(`Enter the ${what}.`).int("Use whole numbers.").min(0, `The ${what} can't be negative.`).max(100_000, `The ${what} is too big.`)

export async function syncProductsAction(): Promise<ActionResult> {
  const s = await shop()
  if (!s) return fail(NOT_CONNECTED)
  try {
    const { products, changed } = await syncProducts(s.ctx, s.creds)
    await linkOrderItems(s.ctx, s.creds)
    refresh()
    return {
      ok: true,
      message: `${products} products are up to date.` + (changed ? ` Stock changed on ${changed}.` : ""),
    }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

// ---------- Products ----------

export async function uploadPhotoAction(data: FormData): Promise<{ ok: true; url: string } | { ok: false; message: string }> {
  const file = data.get("file")
  if (!(file instanceof File) || !["image/webp", "image/jpeg", "image/png"].includes(file.type)) {
    return { ok: false, message: "Choose an image file." }
  }
  const s = await shop()
  if (!s) return { ok: false, message: NOT_CONNECTED }
  try {
    return { ok: true, url: await uploadPhoto(s.creds, await getAccessToken(s.creds), file) }
  } catch (e) {
    return { ok: false, message: errorMessage(e) }
  }
}

const productSchema = z.object({
  title: z.string().trim().min(1, "Enter the product's name.").max(255, "The name is too long."),
  productType: z.string().trim().min(1, "Pick a type.").max(100),
  tags: z.array(z.string().trim().min(1).max(100)).max(100),
  /** Shopify collection IDs to put it in and take it out of. */
  collections: z.object({ join: z.array(z.number().int().positive()).max(100), leave: z.array(z.number().int().positive()).max(100) }),
  /** null: not changed, so Shopify's own formatting stays. */
  description: z.string().max(20_000, "The description is too long.").nullable(),
  price: amount("price"),
  compareAtPrice: amount("old price").nullable(),
  cost: amount("cost").nullable(),
  lowStockAt: count("low stock level"),
  status: z.enum(["active", "draft", "archived"]),
  /** In order; the first one is the main photo. Photos not in the list are taken off. */
  photos: z.array(z.union([z.object({ id: z.string().startsWith("gid://shopify/") }), z.object({ url: z.string().regex(STAGED_PHOTO) })])).max(20, "Use at most 20 photos."),
})
export type ProductInput = z.input<typeof productSchema>

const priceProblem = (p: { price: number; compareAtPrice: number | null }) =>
  p.compareAtPrice !== null && p.compareAtPrice <= p.price ? "The old price must be higher than the price. Leave it empty for no discount." : null

export async function addProductAction(input: ProductInput & { stock: number }): Promise<ActionResult & { id?: string }> {
  const parsed = productSchema.extend({ stock: count("stock") }).safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  const p = parsed.data
  const problem = priceProblem(p)
  if (problem) return fail(problem)
  const s = await shop()
  if (!s) return fail(NOT_CONNECTED)
  const { ctx, creds } = s

  const { data: same } = await ctx.supabase
    .from("products")
    .select("id")
    .eq("business_id", ctx.business.id)
    .neq("status", "deleted")
    .eq("title", p.title)
    .limit(1)
  if (same?.length) return fail("You already have a product with this name.")

  let shopifyId: number
  try {
    shopifyId = await createProduct(creds, await getAccessToken(creds), {
      title: p.title,
      productType: p.productType,
      tags: p.tags,
      collections: p.collections.join,
      descriptionHtml: textToHtml(p.description ?? ""),
      active: p.status === "active",
      price: p.price,
      compareAtPrice: p.compareAtPrice,
      cost: p.cost,
      stock: p.stock,
      photos: p.photos.flatMap((x) => ("url" in x ? [x.url] : [])),
    })
  } catch (e) {
    return fail(`Shopify: ${errorMessage(e)} Nothing was added.`)
  }
  try {
    await syncUntilPhoto(ctx, creds, shopifyId, p.photos.length > 0)
    const { data: row } = await ctx.supabase
      .from("products")
      .update({ low_stock_at: p.lowStockAt })
      .eq("business_id", ctx.business.id)
      .eq("shopify_product_id", shopifyId)
      .select("id, cost")
      .single()
    if (row && p.stock > 0) {
      await ctx.supabase.from("stock_moves").insert({
        business_id: ctx.business.id,
        product_id: row.id,
        change: p.stock,
        kind: "count",
        unit_cost: row.cost,
        note: "Stock when the product was added",
      })
    }
    refresh()
    return { ok: true, message: `Added ${p.title} in DakghorOS and Shopify.`, id: row?.id }
  } catch (e) {
    console.error(e)
    return { ok: true, message: `Added ${p.title} in Shopify. Press Sync with Shopify to see it here.` }
  }
}

/** A new photo takes Shopify a few seconds to prepare. */
async function syncUntilPhoto(ctx: SessionContext, creds: ShopifyCredentials, shopifyId: number, wantsPhoto: boolean) {
  for (let i = 0; i < 6; i++) {
    const rows = await syncProduct(ctx, creds, shopifyId)
    if (!wantsPhoto || rows[0]?.image_url) return
    await new Promise((r) => setTimeout(r, 1500))
  }
}

export async function saveProductAction(id: string, input: ProductInput): Promise<ActionResult> {
  const parsed = productSchema.safeParse(input)
  if (!parsed.success || !z.uuid().safeParse(id).success) return fail(parsed.error?.issues[0].message ?? "Product not found.")
  const p = parsed.data
  const problem = priceProblem(p)
  if (problem) return fail(problem)
  const s = await shop()
  if (!s) return fail(NOT_CONNECTED)
  const { ctx, creds } = s
  const { data: row } = await ctx.supabase.from("products").select("*").eq("business_id", ctx.business.id).eq("id", id).maybeSingle()
  if (!row || row.status === "deleted") return fail("This product no longer exists in Shopify.")

  try {
    const token = await getAccessToken(creds)
    const price = row.price !== p.price ? { price: p.price } : {}
    const compare = row.compare_at_price !== p.compareAtPrice ? { compareAtPrice: p.compareAtPrice } : {}
    const cost = row.cost !== p.cost ? { cost: p.cost } : {}
    const variant = { ...price, ...compare, ...cost }
    if (Object.keys(variant).length) await updateVariant(creds, token, row.shopify_product_id, row.shopify_variant_id, variant)

    const added = p.photos.flatMap((x) => ("url" in x ? [x.url] : []))
    const media = await updateProduct(
      creds,
      token,
      row.shopify_product_id,
      {
        title: p.title,
        productType: p.productType,
        tags: p.tags,
        ...(p.collections.join.length ? { collectionsToJoin: p.collections.join.map(collectionGid) } : {}),
        ...(p.collections.leave.length ? { collectionsToLeave: p.collections.leave.map(collectionGid) } : {}),
        status: p.status.toUpperCase() as "ACTIVE" | "DRAFT" | "ARCHIVED",
        ...(p.description === null ? {} : { descriptionHtml: textToHtml(p.description) }),
      },
      added,
    )
    // New photos come back at the end of the list, in the order they were sent.
    const fresh = added.length ? media.slice(-added.length) : []
    const wanted = p.photos.map((x) => ("id" in x ? x.id : fresh.shift()!)).filter(Boolean)
    const removed = media.filter((m) => !wanted.includes(m))
    if (removed.length) await removePhotos(creds, token, row.shopify_product_id, removed)
    if (wanted.length > 1 && wanted.some((m, i) => media.filter((x) => !removed.includes(x))[i] !== m)) {
      await orderPhotos(creds, token, row.shopify_product_id, wanted)
    }
    await syncUntilPhoto(ctx, creds, row.shopify_product_id, added.length > 0)
  } catch (e) {
    await syncProduct(ctx, creds, row.shopify_product_id).catch(() => {})
    refresh()
    return fail(`Shopify: ${errorMessage(e)} Check the product: part of your change may be saved.`)
  }
  const { error } = await ctx.supabase.from("products").update({ low_stock_at: p.lowStockAt }).eq("id", id)
  if (error) return fail(errorMessage(error))
  refresh()
  return { ok: true, message: "Saved in DakghorOS and Shopify." }
}

/** Archives or brings back products. Archived ones leave the website but keep their history. */
export async function setProductsStatusAction(ids: string[], status: "active" | "archived"): Promise<ActionResult> {
  const parsed = z.object({ ids: z.array(z.uuid()).min(1).max(200), status: z.enum(["active", "archived"]) }).safeParse({ ids, status })
  if (!parsed.success) return fail("Select 1 to 200 products.")
  const s = await shop()
  if (!s) return fail(NOT_CONNECTED)
  const { ctx, creds } = s
  const { data: rows, error } = await ctx.supabase
    .from("products")
    .select("id, title, status, shopify_product_id")
    .eq("business_id", ctx.business.id)
    .in("id", parsed.data.ids)
  if (error) return fail(errorMessage(error))
  const problems: string[] = []
  let done = 0
  const token = await getAccessToken(creds).catch(() => null)
  if (!token) return fail("Shopify could not be reached. Nothing was changed.")
  await eachLimit(rows, 4, async (row) => {
    if (row.status === status || row.status === "deleted") return
    try {
      await updateProduct(creds, token, row.shopify_product_id, { status: status === "active" ? "ACTIVE" : "ARCHIVED" })
      const { error: saveError } = await ctx.supabase.from("products").update({ status }).eq("id", row.id)
      if (saveError) throw saveError
      done++
    } catch (e) {
      problems.push(`${row.title}: ${errorMessage(e)}`)
    }
  })
  refresh()
  const what = status === "active" ? "Brought back" : "Archived"
  return {
    ok: problems.length === 0,
    message: done ? `${what} ${done} product${done === 1 ? "" : "s"}, in Shopify too.` : "Nothing changed.",
    details: problems,
  }
}

const stockSchema = z.object({
  id: z.uuid(),
  kind: z.enum(["count", "damaged", "lost"]),
  /** count: what is free to sell after counting. damaged/lost: how many are gone. */
  quantity: count("number"),
  /** What the page showed, so a sale in the meantime isn't undone. */
  seen: z.number().int(),
  note: z.string().trim().max(500, "Use at most 500 characters in the note."),
})

export async function changeStockAction(input: z.input<typeof stockSchema>): Promise<ActionResult> {
  const parsed = stockSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  const { id, kind, quantity, seen, note } = parsed.data
  const s = await shop()
  if (!s) return fail(NOT_CONNECTED)
  const change = kind === "count" ? quantity - seen : -quantity
  if (!change) return { ok: true, message: "The stock was already right." }
  const { data: row } = await s.ctx.supabase.from("products").select("stock").eq("business_id", s.ctx.business.id).eq("id", id).maybeSingle()
  if (!row) return fail("Product not found.")
  if (row.stock !== seen) {
    refresh()
    return fail(`The stock changed to ${row.stock} while this was open. Check the number and try again.`)
  }
  try {
    const reason = kind === "count" ? "correction" : kind === "damaged" ? "damaged" : "shrinkage"
    await changeStock(s.ctx, s.creds, [{ product_id: id, change, kind, note: note || null }], reason)
  } catch (e) {
    return fail(`Shopify: ${errorMessage(e)} Nothing was changed.`)
  }
  refresh()
  return { ok: true, message: `Stock is now ${seen + change}, in Shopify too.` }
}

// ---------- Returned parcels ----------

const returnSchema = z.object({
  orderId: z.uuid(),
  lines: z.array(z.object({ good: count("number"), damaged: count("number"), lost: count("number") })).max(100),
})

/** A cancelled parcel is back. Only now do its products go into stock again. */
export async function receiveReturnAction(input: z.input<typeof returnSchema>): Promise<ActionResult> {
  const parsed = returnSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  const { orderId, lines } = parsed.data
  const s = await shop()
  if (!s) return fail(NOT_CONNECTED)
  const { ctx, creds } = s
  const { data: order } = await ctx.supabase
    .from("orders")
    .select("id, order_number, items, return_state")
    .eq("business_id", ctx.business.id)
    .eq("id", orderId)
    .maybeSingle()
  if (!order || order.return_state !== "waiting") return fail("This parcel was already received.")
  const items = orderItems(order)
  if (items.length !== lines.length) return fail("The order changed. Reload the page and try again.")

  const variants = items.flatMap((i) => (i.variantId ? [i.variantId] : []))
  const { data: products, error } = await ctx.supabase
    .from("products")
    .select("id, shopify_variant_id, status, cost")
    .eq("business_id", ctx.business.id)
    .in("shopify_variant_id", variants)
  if (error) return fail(errorMessage(error))

  const moves: StockMove[] = []
  const skipped: string[] = []
  let kept = 0
  for (const [i, item] of items.entries()) {
    const { good, damaged, lost } = lines[i]
    const product = products.find((p) => p.shopify_variant_id === item.variantId)
    const customerKept = item.quantity - good - damaged - lost
    if (customerKept < 0) return fail(`${item.name}: the parcel only had ${item.quantity}.`)
    kept += customerKept * Number(product?.cost ?? 0)
    if (!product || product.status === "deleted") {
      if (good + damaged + lost) skipped.push(`${item.name}: it's no longer in Shopify, so its stock can't change.`)
      continue
    }
    const base = { product_id: product.id, order_id: order.id, note: order.order_number }
    moves.push({ ...base, change: good + damaged + lost, kind: "return" })
    moves.push({ ...base, change: -damaged, kind: "damaged" }, { ...base, change: -lost, kind: "lost" })
  }

  // Claim it first, so pressing the button twice can't add the stock twice.
  const { data: claimed, error: claimError } = await ctx.supabase
    .from("orders")
    .update({ return_state: "done", returned_at: new Date().toISOString(), kept_cost: Math.round(kept * 100) / 100 })
    .eq("id", order.id)
    .eq("return_state", "waiting")
    .select("id")
  if (claimError) return fail(errorMessage(claimError))
  if (!claimed.length) return fail("This parcel was already received.")
  try {
    await changeStock(ctx, creds, moves, "restock")
  } catch (e) {
    await ctx.supabase.from("orders").update({ return_state: "waiting", returned_at: null, kept_cost: 0 }).eq("id", order.id)
    return fail(`Shopify: ${errorMessage(e)} Nothing was changed.`)
  }
  refresh()
  const back = lines.reduce((t, l) => t + l.good, 0)
  return {
    ok: true,
    message: `${order.order_number} received. ${back} product${back === 1 ? "" : "s"} back in stock, in Shopify too.`,
    details: skipped,
  }
}

// ---------- Purchases ----------

const purchaseSchema = z.object({
  id: z.uuid().nullable(),
  supplier: z.string().trim().min(1, "Enter the supplier.").max(80, "The supplier's name is too long."),
  date: z.iso.date("Pick a date."),
  extraCost: amount("extra cost"),
  note: z.string().trim().max(500, "Use at most 500 characters in the note."),
  items: z
    .array(z.object({ productId: z.uuid(), quantity: count("quantity").min(1, "Each product needs at least 1."), unitCost: amount("cost") }))
    .min(1, "Add at least one product.")
    .max(200, "Use at most 200 products in one purchase."),
})
export type PurchaseInput = z.input<typeof purchaseSchema>

export async function savePurchaseAction(input: PurchaseInput): Promise<ActionResult & { id?: string }> {
  const parsed = purchaseSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  const p = parsed.data
  if (p.date > todayDhaka()) return fail("The date can't be in the future.")
  if (new Set(p.items.map((i) => i.productId)).size !== p.items.length) return fail("The same product is in the list twice.")
  const ctx = await requireBusiness()
  const row = { supplier: p.supplier, purchased_on: p.date, extra_cost: p.extraCost, note: p.note || null }

  let id = p.id
  if (id) {
    const { data: items } = await ctx.supabase.from("purchase_items").select("received").eq("purchase_id", id)
    if (items?.some((i) => i.received > 0)) return fail("Some products already arrived, so this purchase can't change any more.")
    const { data, error } = await ctx.supabase.from("purchases").update(row).eq("business_id", ctx.business.id).eq("id", id).select("id")
    if (error) return fail(errorMessage(error))
    if (!data.length) return fail("This purchase no longer exists.")
    const { error: clearError } = await ctx.supabase.from("purchase_items").delete().eq("purchase_id", id)
    if (clearError) return fail(errorMessage(clearError))
  } else {
    const { data, error } = await ctx.supabase.from("purchases").insert({ business_id: ctx.business.id, ...row }).select("id").single()
    if (error) return fail(errorMessage(error))
    id = data.id
  }
  const { error } = await ctx.supabase.from("purchase_items").insert(
    p.items.map((i) => ({
      business_id: ctx.business.id,
      purchase_id: id!,
      product_id: i.productId,
      quantity: i.quantity,
      unit_cost: i.unitCost,
    })),
  )
  if (error) {
    if (!p.id) await ctx.supabase.from("purchases").delete().eq("id", id)
    return fail(errorMessage(error))
  }
  revalidatePath("/inventory/purchases")
  return { ok: true, message: p.id ? "Purchase saved." : "Purchase added.", id }
}

export async function deletePurchaseAction(id: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(id).success) return fail("This purchase no longer exists.")
  const ctx = await requireBusiness()
  const { data: p } = await ctx.supabase.from("purchase_list").select("received, paid").eq("business_id", ctx.business.id).eq("id", id).maybeSingle()
  if (!p) return fail("This purchase no longer exists.")
  if (p.received > 0) return fail("Products from this purchase are already in your stock, so it can't be deleted.")
  const { error } = await ctx.supabase.from("purchases").delete().eq("business_id", ctx.business.id).eq("id", id)
  // 23503: a payment still points at it.
  if (error) return fail(error.code === "23503" ? "This purchase has payments. Delete them in the cash book first." : errorMessage(error))
  revalidatePath("/inventory/purchases")
  return { ok: true, message: "Purchase deleted." }
}

const arriveSchema = z.object({
  id: z.uuid(),
  lines: z.array(z.object({ item_id: z.uuid(), quantity: count("quantity") })).max(200),
})

export async function receivePurchaseAction(input: z.input<typeof arriveSchema>): Promise<ActionResult> {
  const parsed = arriveSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  const lines = parsed.data.lines.filter((l) => l.quantity > 0)
  if (!lines.length) return fail("Enter how many arrived.")
  const s = await shop()
  if (!s) return fail(NOT_CONNECTED)
  try {
    await receivePurchase(s.ctx, s.creds, parsed.data.id, lines)
  } catch (e) {
    return fail(`${errorMessage(e)} Nothing was added to the stock.`)
  }
  refresh()
  const pieces = lines.reduce((t, l) => t + l.quantity, 0)
  return { ok: true, message: `${pieces} piece${pieces === 1 ? "" : "s"} added to the stock, in Shopify too.` }
}

const paySchema = z.object({
  id: z.uuid(),
  amount: amount("amount").min(0.01, "Enter an amount above 0."),
  date: z.iso.date("Pick a date."),
  accountId: z.uuid("Pick whose fund it is."),
  note: z.string().trim().max(500, "Use at most 500 characters in the note."),
})

/** Paying a supplier: a normal cash book entry, linked to the purchase. */
export async function payPurchaseAction(input: z.input<typeof paySchema>): Promise<ActionResult> {
  const parsed = paySchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  const p = parsed.data
  const ctx = await requireBusiness()
  const [{ data: purchase }, { data: settings }, { data: account }] = await Promise.all([
    ctx.supabase.from("purchases").select("supplier").eq("business_id", ctx.business.id).eq("id", p.id).maybeSingle(),
    ctx.supabase.from("finance_settings").select("starts_on").eq("business_id", ctx.business.id).maybeSingle(),
    ctx.supabase.from("finance_accounts").select("id").eq("business_id", ctx.business.id).eq("id", p.accountId).maybeSingle(),
  ])
  if (!purchase) return fail("This purchase no longer exists.")
  if (!settings || !account) return fail("Pick whose fund it is.")
  if (p.date < settings.starts_on) return fail(`The cash book starts on ${formatDay(settings.starts_on)}.`)
  if (p.date > todayDhaka()) return fail("The date can't be in the future.")
  const { error } = await ctx.supabase.from("finance_entries").insert({
    business_id: ctx.business.id,
    entry_date: p.date,
    kind: "stock",
    amount: p.amount,
    account_id: p.accountId,
    purchase_id: p.id,
    note: p.note || purchase.supplier,
  })
  if (error) return fail(errorMessage(error))
  refresh()
  return { ok: true, message: "Payment saved, and added to the cash book." }
}
