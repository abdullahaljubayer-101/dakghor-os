import "server-only"

import type { BusinessContext, ShopifyCredentials, SteadfastCredentials } from "@/lib/dal"
import { markAsPaid } from "@/lib/integrations/shopify"
import { getPayout, listPayouts, type PayoutParcel } from "@/lib/integrations/steadfast"
import { LIVE_SOURCES } from "@/lib/orders"

/** Only parcels the rider actually handed over count as paid; returned (cancelled) ones collected nothing. */
export const PAID_DELIVERY_STATUSES = ["delivered"] as const

export interface PayoutSyncResult {
  newPayouts: number
  paidOrders: string[]
  /** Consignments seen in payouts, so missing consignment IDs can be filled in. */
  parcels: PayoutParcel[]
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
      }
      if (!known.has(payout.paymentId)) newPayouts++
    } catch (e) {
      problems.push(`Payout ${summary.paymentId}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  // Link parcels whose order came in after the payout was saved.
  const { data: unlinked } = await ctx.supabase
    .from("steadfast_payout_items")
    .select("id, invoice")
    .eq("business_id", ctx.business.id)
    .is("order_id", null)
  for (const item of unlinked ?? []) {
    const orderId = orderIdByInvoice.get(item.invoice)
    if (orderId) await ctx.supabase.from("steadfast_payout_items").update({ order_id: orderId }).eq("id", item.id)
  }

  // Orders paid out by Steadfast but still Unpaid here.
  const { data: due, error: dueError } = await ctx.supabase
    .from("steadfast_payout_items")
    .select("order_id, steadfast_payouts!inner(status_label), orders!inner(id, order_number, shopify_order_id, payment_status, order_status)")
    .eq("business_id", ctx.business.id)
    .in("delivery_status", [...PAID_DELIVERY_STATUSES])
    .eq("steadfast_payouts.status_label", "paid")
    .eq("orders.payment_status", "unpaid")
    .neq("orders.order_status", "cancelled")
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

  return { newPayouts, paidOrders, parcels, problems }
}
