"use server"

import { refresh } from "next/cache"
import { z } from "zod"

import { trySaveProductCosts } from "@/lib/costs"
import { syncCustomer } from "@/lib/customers"
import { getShopifyCredentials, requireBusiness, type SessionContext, type ShopifyCredentials } from "@/lib/dal"
import type { Json, OrderRow } from "@/lib/database.types"
import { fetchOrder, getAccessToken, ShopifyError } from "@/lib/integrations/shopify"
import { findOrCreateCustomer, matchOrderCustomer } from "@/lib/integrations/shopify-customers"
import { calculateCode } from "@/lib/integrations/shopify-discounts"
import {
  createOrder,
  editOrder,
  fetchEditableOrder,
  recordBkashPayment,
  recordBkashRefund,
  sendConfirmation,
  TotalMismatch,
  updateOrderCustomer,
  withOpenOrder,
  type OrderChange,
} from "@/lib/integrations/shopify-orders"
import {
  bookingDetails,
  keepBooked,
  courierCodAmount,
  DELIVERY_OPTIONS,
  deliveryOption,
  formatTaka,
  FREE_DELIVERY,
  LIVE_SOURCES,
  normalizeBdPhone,
  orderEditable,
  orderItems,
  type OrderItem,
} from "@/lib/orders"
import { importShopifyOrder } from "@/lib/order-import"
import { itemChanges, recordOrderEdit, settleLevels } from "@/lib/stock"

import type { ActionResult } from "./actions"

export interface EditResult extends ActionResult {
  /** Shopify came to another total: show it, so it can be saved again. */
  total?: number
  id?: string
}

const fail = (message: string): EditResult => ({ ok: false, message })

function errorMessage(e: unknown): string {
  if (e instanceof ShopifyError) return e.message
  console.error(e)
  return "Something went wrong. Please try again."
}

const NOT_CONNECTED = "Connect Shopify in Settings first: orders are also changed there."

const customerSchema = z.object({
  name: z.string().trim().min(1, "Enter the customer's name.").max(100, "The name is too long."),
  phone: z.string().transform((v, ctx) => {
    const phone = normalizeBdPhone(v)
    if (phone) return phone
    ctx.addIssue({ code: "custom", message: "Enter a valid 11-digit phone number starting with 01." })
    return z.NEVER
  }),
  email: z.union([z.literal("").transform(() => null), z.email("This email address isn't valid.")]),
  address: z.string().trim().min(1, "Enter the address.").max(400, "The address is too long."),
  city: z.string().trim().max(80, "The city is too long."),
  note: z.string().trim().max(1000, "The note is too long.").transform((v) => v || null),
})
export type CustomerInput = z.input<typeof customerSchema>

const pricingFields = {
  delivery: z.string().refine((v) => DELIVERY_OPTIONS.some((o) => o.title === v), "Pick a delivery option."),
  discount: z.number("Enter the discount.").min(0, "The discount can't be negative.").max(1_000_000),
  expectedTotal: z.number().min(0, "The discount is more than the order."),
}
const quantity = z.number("Enter a quantity.").int("Quantities are whole numbers.").max(1000, "That quantity is too high.")
const addedSchema = z.array(z.object({ productId: z.uuid(), quantity: quantity.min(1, "Quantities start at 1.") })).max(50)

async function loadOrder(ctx: SessionContext, id: string): Promise<OrderRow | null> {
  const { data, error } = await ctx.supabase.from("orders").select("*").eq("business_id", ctx.business.id).eq("id", id).in("source", LIVE_SOURCES).maybeSingle()
  if (error) throw error
  return data
}

const LOCKED = "This order is finished or already paid by COD, so it can't be changed any more."
const chargeOf = (delivery: string) => DELIVERY_OPTIONS.find((o) => o.title === delivery)!.charge
/** Products can only be sold when they are in stock, going by Shopify's numbers right now. */
async function checkStock(ctx: SessionContext, creds: ShopifyCredentials, wanted: { productId?: string; variantId?: number; more: number }[]) {
  const asked = wanted.filter((w) => w.more > 0)
  if (!asked.length) return new Map<string, number>()
  const read = async () => {
    const ids = asked.flatMap((w) => w.productId ?? [])
    const variants = asked.flatMap((w) => w.variantId ?? [])
    const query = ctx.supabase
      .from("products")
      .select("id, shopify_variant_id, inventory_item_id, title, variant_title, stock, status")
      .eq("business_id", ctx.business.id)
    const { data, error } = await query.or(
      [ids.length && `id.in.(${ids.join(",")})`, variants.length && `shopify_variant_id.in.(${variants.join(",")})`].filter(Boolean).join(","),
    )
    if (error) throw error
    return data
  }
  await settleLevels(ctx, creds, (await read()).map((p) => p.inventory_item_id))
  const products = await read()
  const need = new Map<string, number>()
  for (const w of asked) {
    const product = products.find((p) => p.id === w.productId || p.shopify_variant_id === w.variantId)
    if (!product) throw new ShopifyError("One of the products isn't in the shop any more.")
    need.set(product.id, (need.get(product.id) ?? 0) + w.more)
  }
  for (const product of products) {
    const n = need.get(product.id) ?? 0
    const name = product.variant_title ? `${product.title} - ${product.variant_title}` : product.title
    if (product.status !== "active") throw new ShopifyError(`${name} isn't for sale (${product.status}).`)
    if (n > product.stock) {
      throw new ShopifyError(
        product.stock > 0 ? `Only ${product.stock} more of ${name} in stock.` : `${name} is out of stock.`,
      )
    }
  }
  return new Map(products.map((p) => [p.id, p.shopify_variant_id]))
}

/**
 * Shopify also sends a message about changes made here. While `work` runs that message is ignored, or the same
 * change would be counted twice. The mark ends by itself if this crashes, and the next sync looks again.
 */
async function whileChanging<T>(ctx: SessionContext, id: string, work: () => Promise<T>): Promise<T> {
  const mark = (changing_until: string | null) => ctx.supabase.from("orders").update({ changing_until }).eq("id", id)
  const { error } = await mark(new Date(Date.now() + 2 * 60 * 1000).toISOString())
  if (error) throw error
  try {
    return await work()
  } finally {
    await mark(null)
  }
}

/** Writes down here what an edit changed in Shopify: products, amounts, stock, cost and what is paid. */
async function saveEdit(ctx: SessionContext, creds: ShopifyCredentials, order: OrderRow, change: OrderChange, total: number) {
  const fetched = await fetchOrder(creds, order.shopify_order_id!)
  if (!fetched) throw new ShopifyError("Shopify can't find this order any more.")
  const before = orderItems(order)
  const gross = (items: OrderItem[]) => items.reduce((t, i) => t + i.quantity * i.unitPrice, 0)
  const subtotal = total - change.deliveryCharge + change.discount
  const oldSubtotal = Number(order.total_amount) - Number(order.delivery_charge) + Number(order.discount)
  // Free delivery from Shopify is part of its discounts too, and an edit doesn't change that part.
  const freeDelivery = Math.max(0, Number(order.shopify_discount) - Math.max(0, gross(before) - oldSubtotal))
  const paid = Number(order.bkash_paid)
  const paidUp = paid > 0 && paid >= total
  const sendBack = Math.max(0, Math.round((paid - total) * 100) / 100)

  const { error } = await ctx.supabase
    .from("orders")
    .update({
      items: fetched.items as unknown as Json,
      items_linked: true,
      shipping_title: change.deliveryTitle,
      delivery_charge: change.deliveryCharge,
      ...(change.deliveryCharge > 0 ? { usual_delivery: change.deliveryCharge } : {}),
      discount: change.discount,
      shopify_discount: Math.round((freeDelivery + Math.max(0, gross(fetched.items) - subtotal)) * 100) / 100,
      total_amount: total,
      payment_status: paidUp ? "paid_bkash" : total === 0 ? order.payment_status : "unpaid",
      bkash_paid: Math.min(paid, total),
      ...(sendBack ? { refund_due: Number(order.refund_due) + sendBack } : {}), // stays on the Dashboard until it was sent
      ...keepBooked(order),
    })
    .eq("id", order.id)
  if (error) throw error

  // The order is right from here on; stock and cost catch up by themselves at night if this part fails.
  try {
    const cost = await recordOrderEdit(ctx, creds, order.id, itemChanges(before, fetched.items))
    if (order.product_cost !== null && cost !== 0) {
      await ctx.supabase
        .from("orders")
        .update({ product_cost: cost === null ? null : Math.max(0, Number(order.product_cost) + cost) })
        .eq("id", order.id)
    }
    if (order.product_cost === null || cost === null) await trySaveProductCosts(ctx, creds, order.shopify_order_id!)
  } catch (e) {
    console.error("[order edit stock]", e)
  }
  return { sendBack }
}

const editSchema = z.object({
  id: z.uuid(),
  lines: z.array(z.object({ lineId: z.number().int(), quantity: quantity.min(0) })).max(100),
  added: addedSchema,
  ...pricingFields,
})

/** Changes an order's products, delivery and discount, in Shopify first. The customer gets one email. */
export async function editOrderAction(input: z.input<typeof editSchema>): Promise<EditResult> {
  const parsed = editSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  const { id, lines, added, delivery, discount, expectedTotal } = parsed.data
  const ctx = await requireBusiness()
  try {
    const order = await loadOrder(ctx, id)
    if (!order || order.shopify_order_id === null) return fail("Order not found.")
    if (!orderEditable(order)) return fail(LOCKED)
    const creds = await getShopifyCredentials(ctx)
    if (!creds) return fail(NOT_CONNECTED)
    const token = await getAccessToken(creds)

    const live = await fetchEditableOrder(creds, token, order.shopify_order_id)
    if (lines.some((l) => !live.lines.some((x) => x.id === l.lineId))) {
      return fail("This order was changed in Shopify in the meantime. Reload the page and try again.")
    }
    const wanted = new Map(lines.map((l) => [l.lineId, l.quantity]))
    const quantities = live.lines
      .map((l) => ({ lineId: l.id, quantity: wanted.get(l.id) ?? l.quantity, more: (wanted.get(l.id) ?? l.quantity) - l.quantity, variantId: l.variantId }))
      .filter((l) => l.more !== 0)
    const left = live.lines.reduce((t, l) => t + (wanted.get(l.id) ?? l.quantity), 0) + added.length
    if (!left) return fail("An order needs at least one product. To drop everything, cancel the order.")

    const charge = chargeOf(delivery)
    // The same option as before keeps Shopify's own name for it.
    const sameOption = deliveryOption(order).title === delivery && Number(order.delivery_charge) === charge
    const deliveryTitle = (sameOption && order.shipping_title) || delivery
    if (!quantities.length && !added.length && sameOption && Number(order.discount) === discount) {
      return { ok: true, message: "Nothing changed." }
    }
    if (quantities.some((l) => l.more > 0 && !l.variantId)) return fail("A product that was deleted from the shop can't be added.")

    // One check for both kinds, so the same product on two lines counts together.
    const variants = await checkStock(ctx, creds, [
      ...quantities.map((l) => ({ variantId: l.variantId ?? undefined, more: l.more })),
      ...added.map((a) => ({ productId: a.productId, more: a.quantity })),
    ])
    const change: OrderChange = {
      quantities,
      added: added.map((a) => ({ variantId: variants.get(a.productId)!, quantity: a.quantity })),
      deliveryTitle,
      deliveryCharge: charge,
      discount,
      expectedTotal,
    }
    const stage = order.order_status as "pending" | "hold" | "processing"
    const { total, note, sendBack } = await whileChanging(ctx, order.id, async () => {
      const { result, note } = await withOpenOrder(creds, token, order.shopify_order_id!, stage, () =>
        editOrder(creds, token, order.shopify_order_id!, change, true),
      )
      return { total: result, note, ...(await saveEdit(ctx, creds, order, change, result)) }
    })
    let money = ""
    if (sendBack > 0) {
      money = ` Send ${formatTaka(sendBack)} back to the customer by bKash.`
      await recordBkashRefund(creds, token, order.shopify_order_id, sendBack).catch((e) => {
        money += ` Shopify could not record that: ${errorMessage(e)}`
      })
    }
    refresh()
    return { ok: true, message: `Saved in DakghorOS and Shopify. ${order.order_number} total is now ${formatTaka(total)}.${money}${note}` }
  } catch (e) {
    if (e instanceof TotalMismatch) {
      return { ...fail(`Shopify makes the total ${formatTaka(e.total)}. Nothing was saved. Press Save again to use that total.`), total: e.total }
    }
    return fail(errorMessage(e))
  }
}

// ---------- Customer details ----------

export async function updateCustomerAction(id: string, input: CustomerInput): Promise<ActionResult> {
  const parsed = customerSchema.safeParse(input)
  if (!z.uuid().safeParse(id).success || !parsed.success) return fail(parsed.error?.issues[0].message ?? "Order not found.")
  const customer = parsed.data
  const ctx = await requireBusiness()
  try {
    const order = await loadOrder(ctx, id)
    if (!order || order.shopify_order_id === null) return fail("Order not found.")
    if (!["pending", "hold", "processing"].includes(order.order_status)) return fail(LOCKED)
    const creds = await getShopifyCredentials(ctx)
    if (!creds) return fail(NOT_CONNECTED)
    const token = await getAccessToken(creds)
    await updateOrderCustomer(creds, token, order.shopify_order_id, customer)
    // The order itself is right from here on, so a problem with whose it is only gets reported.
    let note = ""
    let customerId = order.shopify_customer_id
    try {
      customerId = await matchOrderCustomer(creds, token, order.shopify_order_id, order, customer)
      if (customerId !== null && customerId !== order.shopify_customer_id) await syncCustomer(ctx, creds, customerId, token)
    } catch (e) {
      note = ` Its customer in Shopify could not be checked: ${errorMessage(e)}`
    }
    const { error } = await ctx.supabase
      .from("orders")
      .update({
        shopify_customer_id: customerId,
        customer_name: customer.name,
        phone: customer.phone,
        email: customer.email,
        address: customer.address,
        city: customer.city,
        customer_note: customer.note,
        ...keepBooked(order),
      })
      .eq("id", id)
    if (error) throw error
    refresh()
    return { ok: true, message: `Customer details saved in DakghorOS and Shopify.${note}` }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

/** You changed the parcel in Steadfast, so both have the same details again. */
export async function steadfastUpdatedAction(id: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(id).success) return fail("Order not found.")
  const ctx = await requireBusiness()
  try {
    const order = await loadOrder(ctx, id)
    if (!order) return fail("Order not found.")
    const { error } = await ctx.supabase.from("orders").update({ booked: bookingDetails(order) as unknown as Json }).eq("id", id)
    if (error) throw error
    refresh()
    return { ok: true, message: "Noted: Steadfast has the new details." }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

// ---------- bKash payments ----------

/** Writes down money that came in by bKash. The rider collects what is left. */
async function takePayment(ctx: SessionContext, creds: ShopifyCredentials, token: string, order: OrderRow, amount: number) {
  await recordBkashPayment(creds, token, order.shopify_order_id!, amount)
  const paid = Math.round((Number(order.bkash_paid) + amount) * 100) / 100
  const { error } = await ctx.supabase
    .from("orders")
    .update({ bkash_paid: paid, ...(paid >= Number(order.total_amount) ? { payment_status: "paid_bkash" as const } : {}), ...keepBooked(order) })
    .eq("id", order.id)
  if (error) throw error
}

export async function addBkashPaymentAction(id: string, amount: number): Promise<ActionResult> {
  const parsed = z.object({ id: z.uuid(), amount: z.number("Enter the amount.").positive("Enter the amount.").multipleOf(0.01) }).safeParse({ id, amount })
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  const ctx = await requireBusiness()
  try {
    const order = await loadOrder(ctx, id)
    if (!order || order.shopify_order_id === null) return fail("Order not found.")
    if (order.payment_status !== "unpaid" || order.order_status === "cancelled") return fail("This order isn't waiting for a payment.")
    const due = Math.round((Number(order.total_amount) - Number(order.bkash_paid)) * 100) / 100
    if (amount > due) return fail(`Only ${formatTaka(due)} is still to be paid.`)
    const creds = await getShopifyCredentials(ctx)
    if (!creds) return fail(NOT_CONNECTED)
    await takePayment(ctx, creds, await getAccessToken(creds), order, amount)
    refresh()
    return { ok: true, message: amount === due ? `${order.order_number} is now fully paid by bKash.` : `Saved. The rider collects the other ${formatTaka(courierCodAmount({ ...order, bkash_paid: Number(order.bkash_paid) + amount }))}.` }
  } catch (e) {
    return fail(errorMessage(e))
  }
}

// ---------- New chat and phone orders ----------

const codeField = z.string().trim().min(1).max(255)
const codeSchema = z.object({ code: codeField, added: addedSchema.min(1), delivery: pricingFields.delivery })

export type CodePrice = { ok: true; itemsOff: number; deliveryOff: number } | { ok: false; message: string }

/** What a discount code takes off a new order, worked out by Shopify. */
export async function priceCodeAction(input: z.input<typeof codeSchema>): Promise<CodePrice> {
  const parsed = codeSchema.safeParse(input)
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0].message }
  const { code, added, delivery } = parsed.data
  const ctx = await requireBusiness()
  try {
    const creds = await getShopifyCredentials(ctx)
    if (!creds) return { ok: false, message: NOT_CONNECTED }
    const { data, error } = await ctx.supabase
      .from("products")
      .select("id, shopify_variant_id")
      .eq("business_id", ctx.business.id)
      .in("id", added.map((a) => a.productId))
    if (error) throw error
    const variants = new Map(data.map((p) => [p.id, p.shopify_variant_id]))
    if (added.some((a) => !variants.has(a.productId))) return { ok: false, message: "One of the products isn't in the shop any more." }
    const { itemsOff, deliveryOff } = await calculateCode(creds, await getAccessToken(creds), code, {
      lines: added.map((a) => ({ variantId: variants.get(a.productId)!, quantity: a.quantity })),
      deliveryTitle: delivery,
      deliveryCharge: chargeOf(delivery),
    })
    return { ok: true, itemsOff, deliveryOff }
  } catch (e) {
    return { ok: false, message: errorMessage(e) }
  }
}

const newOrderSchema = z.object({
  source: z.enum(["chat", "phone"]),
  customer: customerSchema,
  added: addedSchema.min(1, "Add at least one product."),
  code: codeField.nullable(),
  ...pricingFields,
  bkashPaid: z.number().min(0, "The bKash amount can't be negative.").multipleOf(0.01),
})

export async function createOrderAction(input: z.input<typeof newOrderSchema>): Promise<EditResult> {
  const parsed = newOrderSchema.safeParse(input)
  if (!parsed.success) return fail(parsed.error.issues[0].message)
  const { source, customer, added, code, delivery, discount, expectedTotal, bkashPaid } = parsed.data
  if (bkashPaid > expectedTotal) return fail("The bKash amount is more than the total.")
  const ctx = await requireBusiness()
  const creds = await getShopifyCredentials(ctx)
  if (!creds) return fail(NOT_CONNECTED)

  let order: OrderRow | null = null
  const problems: string[] = []
  let belongsTo = ""
  try {
    const variants = await checkStock(ctx, creds, added.map((a) => ({ productId: a.productId, more: a.quantity })))
    const token = await getAccessToken(creds)
    const lines = added.map((a) => ({ variantId: variants.get(a.productId)!, quantity: a.quantity }))
    const deliveryCharge = chargeOf(delivery)
    // Worked out again: the code may have ended, or a price changed, since the form was filled in.
    const priced = code ? await calculateCode(creds, token, code, { lines, deliveryTitle: delivery, deliveryCharge }) : null
    if (priced && Math.abs(priced.total - discount - expectedTotal) > 0.1) {
      return fail(`Shopify makes the total ${formatTaka(priced.total - discount)} with ${code}. Nothing was made. Check the total and try again.`)
    }
    // The order matters more than whose it is in Shopify, so a problem here is only reported.
    const owner = await findOrCreateCustomer(creds, token, customer).catch((e) => {
      problems.push(`The customer was not saved in Shopify: ${errorMessage(e)}`)
      return null
    })
    if (owner && !owner.isNew && owner.name.toLowerCase() !== customer.name.toLowerCase()) {
      belongsTo = ` It belongs to your customer ${owner.name || "without a name"}, who has the same email or phone number.`
    }
    const shopifyId = await createOrder(
      creds,
      token,
      { source, customer, customerId: owner?.id ?? null, lines, deliveryTitle: delivery, deliveryCharge, code: priced },
      discount === 0,
    )

    // Shopify also tells us about the new order; whichever comes first adds it.
    await importShopifyOrder(ctx, creds, shopifyId)
    if (owner) await syncCustomer(ctx, creds, owner.id, token).catch((e) => console.error("[customer]", e))
    const { data, error } = await ctx.supabase
      .from("orders")
      .select("*")
      .eq("business_id", ctx.business.id)
      .eq("shopify_order_id", shopifyId)
      .single()
    if (error) throw error
    order = data

    if (discount > 0) {
      try {
        // A free delivery code already made the delivery free.
        const free = Boolean(priced && priced.deliveryOff >= deliveryCharge)
        const change: OrderChange = {
          quantities: [],
          added: [],
          deliveryTitle: free ? FREE_DELIVERY : delivery,
          deliveryCharge: free ? 0 : deliveryCharge,
          discount,
          expectedTotal,
        }
        const made = order
        await whileChanging(ctx, made.id, async () =>
          saveEdit(ctx, creds, made, change, await editOrder(creds, token, shopifyId, change, false)),
        )
        order = (await loadOrder(ctx, order.id))!
      } catch (e) {
        problems.push(`The discount was not added: ${e instanceof TotalMismatch ? e.message : errorMessage(e)}`)
      }
    }
    const total = Number(order.total_amount)
    const paid = Math.min(bkashPaid, total)
    const made = order
    const pay = async () => {
      if (paid <= 0) return
      await takePayment(ctx, creds, token, made, paid).catch((e) =>
        problems.push(`The bKash payment was not saved: ${errorMessage(e)}`),
      )
    }
    const confirm = async () => {
      if (discount === 0 || !customer.email) return // Shopify already sent it, or there is nobody to send it to.
      if (total === 0) return void problems.push("Shopify sends no confirmation email for a Tk 0 order.")
      await sendConfirmation(creds, token, shopifyId, made.order_number).catch((e) =>
        problems.push(`The confirmation email was not sent: ${errorMessage(e)}`),
      )
    }
    // The email says what is left to pay, but Shopify refuses to send it once nothing is.
    if (paid < total) {
      await pay()
      await confirm()
    } else {
      await confirm()
      await pay()
    }
  } catch (e) {
    if (!order) return fail(errorMessage(e))
    problems.push(errorMessage(e))
  }
  refresh()
  return {
    ok: true,
    id: order!.id,
    message: problems.length ? `${order!.order_number} was made, but check it.` : `${order!.order_number} was made in DakghorOS and Shopify.${belongsTo}`,
    details: problems,
  }
}

export interface KnownCustomer {
  orderNumber: string
  name: string
  email: string
  address: string
  city: string
  orders: number
  cancelled: number
}

/** The last order from this phone number, to fill in a returning customer's details. */
export async function findCustomerAction(rawPhone: string): Promise<KnownCustomer | null> {
  const phone = normalizeBdPhone(typeof rawPhone === "string" ? rawPhone : "")
  if (!phone) return null
  const ctx = await requireBusiness()
  const { data } = await ctx.supabase
    .from("orders")
    .select("order_number, customer_name, email, address, city, order_status")
    .eq("business_id", ctx.business.id)
    .eq("phone", phone)
    .order("shopify_created_at", { ascending: false })
    .limit(100)
  const last = data?.[0]
  if (!last) return null
  return {
    orderNumber: last.order_number,
    name: last.customer_name,
    email: last.email ?? "",
    address: last.address,
    city: last.city,
    orders: data.length,
    cancelled: data.filter((o) => o.order_status === "cancelled").length,
  }
}
