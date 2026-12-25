import "server-only"

import type { SessionContext } from "@/lib/dal"
import type { OrderStatus, PaymentStatus, PayoutRow } from "@/lib/database.types"
import { LIVE_SOURCES } from "@/lib/orders"

export interface OrderFact {
  order_status: OrderStatus
  payment_status: PaymentStatus
  total_amount: number
  bkash_paid: number
  shopify_created_at: string
}

/** The few columns the dashboard needs, for every order since Shopify (1000 rows at a time). */
export async function loadOrderFacts(ctx: SessionContext): Promise<OrderFact[]> {
  const out: OrderFact[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await ctx.supabase
      .from("orders")
      .select("order_status, payment_status, total_amount, bkash_paid, shopify_created_at")
      .eq("business_id", ctx.business.id)
      .in("source", LIVE_SOURCES)
      .order("id")
      .range(from, from + 999)
    if (error) throw new Error(error.message)
    out.push(...data.map((o) => ({ ...o, total_amount: Number(o.total_amount), bkash_paid: Number(o.bkash_paid) })))
    if (data.length < 1000) return out
  }
}

export async function loadPayouts(ctx: SessionContext): Promise<PayoutRow[]> {
  const { data, error } = await ctx.supabase
    .from("steadfast_payouts")
    .select("*")
    .eq("business_id", ctx.business.id)
    .order("steadfast_created_at", { ascending: false })
  if (error) throw new Error(error.message)
  return data.map((p) => ({
    ...p,
    collected: Number(p.collected),
    delivery_charges: Number(p.delivery_charges),
    cod_charge: Number(p.cod_charge),
    received: Number(p.received),
  }))
}

/** Start of the current month in Bangladesh time, as an ISO string. */
export function monthStartDhaka(now = new Date()): string {
  const [y, m] = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit" })
    .format(now)
    .split("-")
  return new Date(`${y}-${m}-01T00:00:00+06:00`).toISOString()
}

export const sum = <T,>(rows: T[], pick: (row: T) => number) => rows.reduce((total, row) => total + pick(row), 0)

export const dateFmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Asia/Dhaka" })
export const dateTimeFmt = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Dhaka",
})

/** Steadfast parcel statuses in plain words. */
export function parcelStatusLabel(status: string): string {
  if (status === "delivered") return "Delivered"
  if (status === "partial_delivered") return "Partly delivered"
  if (status === "cancelled") return "Returned"
  return status.replaceAll("_", " ")
}
