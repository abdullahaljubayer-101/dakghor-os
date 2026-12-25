import "server-only"

import { eachLimit } from "@/lib/each-limit"
import type { BusinessContext, ShopifyCredentials, SteadfastCredentials } from "@/lib/dal"
import { markAsPaid } from "@/lib/integrations/shopify"
import { getPayout, listPayouts, type PaidConsignment, type PayoutParcel } from "@/lib/integrations/steadfast"
import { LIVE_SOURCES } from "@/lib/orders"

/** Only parcels the rider actually handed over count as paid; returned (cancelled) ones collected nothing. */
export const PAID_DELIVERY_STATUSES = ["delivered"] as const

/** Fills in consignment IDs (and tracking codes) for orders that don't have one yet, matched by invoice. */
export async function saveConsignmentIds(ctx: BusinessContext, consignments: PaidConsignment[]): Promise<number> {
  if (!consignments.length) return 0
  const byInvoice = new Map(consignments.map((c) => [c.invoice, c]))
  const missing: { id: string; order_number: string; steadfast_tracking_code: string | null }[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await ctx.supabase
      .from("orders")
      .select("id, order_number, steadfast_tracking_code")
      .eq("business_id", ctx.business.id)
      // Old website and sheet orders can have the same number as a Shopify order, but were never Steadfast's.
      .in("source", LIVE_SOURCES)
      .is("steadfast_consignment_id", null)
      .range(from, from + 999)
    if (error) throw error
    missing.push(...data)
    if (data.length < 1000) break
  }
  let saved = 0
  await eachLimit(
    missing.filter((o) => byInvoice.has(o.order_number)),
    10,
    async (o) => {
      const c = byInvoice.get(o.order_number)!
      const { error } = await ctx.supabase
        .from("orders")
        .update({
          steadfast_consignment_id: c.consignmentId,
          steadfast_tracking_code: o.steadfast_tracking_code ?? c.trackingCode,
        })
        .eq("id", o.id)
      if (!error) saved++
    },
  )
  return saved
}

export interface PayoutSyncResult {
  newPayouts: number
  paidOrders: string[]
  problems: string[]
}

/**
 * Saves Steadfast payouts and, for payouts Steadfast has paid, marks their delivered orders Paid (COD):
 * in Shopify first, then DakghorOS. Partly delivered and returned parcels are recorded but don't change
 * the order (they're Cancelled / Voided by the order sync). Safe to repeat: paid payouts are read once,
 * and an order Shopify refused is tried again next time.
 */
export async function syncPayouts(
  ctx: BusinessContext,
  sf: SteadfastCredentials,
  shop: ShopifyCredentials,
  token: () => Promise<string>,
  /** The background job only pays orders already Complete; the rest wait for Sync Order Status. */
  { completeOnly = false } = {},
): Promise<PayoutSyncResult> {
  const problems: string[] = []
  const parcels: PayoutParcel[] = []

  const [payouts, { data: saved, error: savedError }] = await Promise.all([
    listPayouts(sf),
    ctx.supabase.from("steadfast_payouts").select("payment_id, status_label").eq("business_id", ctx.business.id),
  ])
  if (savedError) throw savedError
  const known = new Map(saved.map((p) => [p.payment_id, p.status_label]))
  // New payouts, and ones that weren't paid yet last time (their numbers can still change).
  const toRead = payouts.filter((p) => known.get(p.paymentId) !== "paid")

  // Order IDs by invoice, to link each parcel to its order.
  const orderIdByInvoice = new Map<string, string>()
  for (let from = 0; ; from += 1000) {
    const { data, error } = await ctx.supabase
      .from("orders")
      .select("id, order_number")
      .eq("business_id", ctx.business.id)
      .in("source", LIVE_SOURCES)
      .range(from, from + 999)
    if (error) throw error
    for (const o of data) orderIdByInvoice.set(o.order_number, o.id)
    if (data.length < 1000) break
  }

  let newPayouts = 0
  for (const summary of toRead) {
    try {
      const { payout, parcels: payoutParcels } = await getPayout(sf, summary.paymentId)
      parcels.push(...payoutParcels)
      const { data: row, error } = await ctx.supabase
        .from("steadfast_payouts")
        .upsert(
          {
            business_id: ctx.business.id,
            payment_id: payout.paymentId,
            status_label: payout.status,
            collected: payout.collected,
            delivery_charges: payout.deliveryCharges,
            cod_charge: payout.codCharge,
            received: payout.received,
            method: payout.method,
            parcels: payoutParcels.length,
            steadfast_created_at: payout.createdAt,
            paid_at: payout.paidAt,
            synced_at: new Date().toISOString(),
          },
          { onConflict: "business_id,payment_id" },
        )
        .select("id")
        .single()
      if (error) throw error
      if (payoutParcels.length) {
        const { error: itemsError } = await ctx.supabase.from("steadfast_payout_items").upsert(
          payoutParcels.map((p) => ({
            payout_id: row.id,
            business_id: ctx.business.id,
            order_id: orderIdByInvoice.get(p.invoice) ?? null,
            consignment_id: p.consignmentId,
            invoice: p.invoice,
            cod_amount: p.codAmount,
            delivery_status: p.deliveryStatus,
          })),
          { onConflict: "payout_id,consignment_id" },
        )
        if (itemsError) throw itemsError
        await splitCharges(ctx, row.id)
      }
      if (!known.has(payout.paymentId)) newPayouts++
    } catch (e) {
      problems.push(`Payout ${summary.paymentId}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // Link parcels whose order came in after the payout was saved.
  const { data: unlinked } = await ctx.supabase
    .from("steadfast_payout_items")
    .select("id, invoice, payout_id")
    .eq("business_id", ctx.business.id)
    .is("order_id", null)
  const relinked = new Set<string>()
  for (const item of unlinked ?? []) {
    const orderId = orderIdByInvoice.get(item.invoice)
    if (!orderId) continue
    await ctx.supabase.from("steadfast_payout_items").update({ order_id: orderId }).eq("id", item.id)
    relinked.add(item.payout_id)
  }
  // The split depends on where each order went, so it changes once the order is known.
  for (const payoutId of relinked) await splitCharges(ctx, payoutId)

  // Orders booked outside DakghorOS get their consignment IDs from the payout.
  await saveConsignmentIds(
    ctx,
    parcels.map((p) => ({ consignmentId: p.consignmentId, invoice: p.invoice, trackingCode: null })),
  )

  // Orders paid out by Steadfast but still Unpaid here.
  let dueQuery = ctx.supabase
    .from("steadfast_payout_items")
    .select("order_id, steadfast_payouts!inner(status_label), orders!inner(id, order_number, shopify_order_id, payment_status, order_status)")
    .eq("business_id", ctx.business.id)
    .in("delivery_status", [...PAID_DELIVERY_STATUSES])
    .eq("steadfast_payouts.status_label", "paid")
    .eq("orders.payment_status", "unpaid")
    .neq("orders.order_status", "cancelled")
  if (completeOnly) dueQuery = dueQuery.eq("orders.order_status", "complete")
  const { data: due, error: dueError } = await dueQuery
  if (dueError) throw dueError

  const paidOrders: string[] = []
  const seen = new Set<string>()
  for (const item of due) {
    const order = item.orders
    if (seen.has(order.id)) continue
    seen.add(order.id)
    try {
      if (order.shopify_order_id !== null) await markAsPaid(shop, await token(), order.shopify_order_id)
    } catch (e) {
      problems.push(`${order.order_number}: paid out by Steadfast, but Shopify: ${e instanceof Error ? e.message : String(e)} Left Unpaid.`)
      continue
    }
    const { error } = await ctx.supabase
      .from("orders")
      .update({ payment_status: "paid_cod" })
      .eq("id", order.id)
      .eq("payment_status", "unpaid")
    if (error) problems.push(`${order.order_number}: ${error.message}`)
    else paidOrders.push(order.order_number)
  }

  return { newPayouts, paidOrders, problems }
}

/** Works out each parcel's delivery and COD charge from the payout's totals (see the database function). */
async function splitCharges(ctx: BusinessContext, payoutId: string) {
  const { error } = await ctx.supabase.rpc("split_payout_charges", { payout: payoutId })
  if (error) throw error
}
