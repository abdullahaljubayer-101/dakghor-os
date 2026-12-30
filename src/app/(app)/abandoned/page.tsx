import { CheckCircle2Icon, ShoppingCartIcon, WalletIcon } from "lucide-react"
import type { Metadata } from "next"
import { connection } from "next/server"
import { Suspense } from "react"

import { PageHeader, StatCard } from "@/components/stat-card"
import { Skeleton } from "@/components/ui/skeleton"
import { getShopifyCredentials, requireBusiness, type SessionContext } from "@/lib/dal"
import { getAccessToken } from "@/lib/integrations/shopify"
import { fetchCheckouts, type AbandonedCheckout } from "@/lib/integrations/shopify-checkouts"
import { formatTaka, LIVE_SOURCES } from "@/lib/orders"

import { AbandonedView, type Cart, type CartOrder } from "./abandoned-view"

export const metadata: Metadata = { title: "Abandoned carts" }
export const maxDuration = 60

const DAY = 24 * 3600_000

export default function AbandonedPage() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader title="Abandoned carts" description="Customers who filled in the checkout on your website but didn't order there, read live from Shopify." />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Abandoned />
      </Suspense>
    </div>
  )
}

async function Abandoned() {
  await connection()
  const ctx = await requireBusiness()
  const creds = await getShopifyCredentials(ctx)
  if (!creds) return <p className="rounded-xl border bg-background px-6 py-14 text-center text-sm text-muted-foreground">Connect Shopify in Settings to see abandoned carts.</p>
  const checkouts = await fetchCheckouts(creds, await getAccessToken(creds))
  const carts = await withOrders(ctx, checkouts)
  const open = carts.filter((c) => !c.order)
  const month = open.filter((c) => new Date(c.createdAt).getTime() > new Date().getTime() - 30 * DAY)
  return (
    <>
      <section className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Didn't order" icon={ShoppingCartIcon} value={open.length} note={`${month.length} in the last 30 days`} />
        <StatCard
          label="Worth"
          icon={WalletIcon}
          value={formatTaka(Math.round(month.reduce((t, c) => t + c.total, 0)))}
          note="Carts without an order, last 30 days"
        />
        <StatCard label="Ordered after all" icon={CheckCircle2Icon} value={carts.length - open.length} note={`Of ${carts.length} carts`} tone="positive" />
      </section>
      <AbandonedView carts={carts} />
    </>
  )
}

/** Finds the order the same person made: from a day before the cart, because some order and then fill in a second cart. */
async function withOrders({ supabase, business }: SessionContext, checkouts: AbandonedCheckout[]): Promise<Cart[]> {
  if (!checkouts.length) return []
  const since = new Date(new Date(checkouts[checkouts.length - 1].createdAt).getTime() - DAY).toISOString()
  const byKey = new Map<string, CartOrder[]>()
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("orders")
      .select("id, order_number, order_status, shopify_created_at, shopify_customer_id, phone, email")
      .eq("business_id", business.id)
      .in("source", LIVE_SOURCES)
      .is("deleted_in_shopify_at", null)
      .gte("shopify_created_at", since)
      .order("shopify_created_at")
      .order("id")
      .range(from, from + 999)
    if (error) throw new Error(error.message)
    for (const o of data) {
      const order = { id: o.id, number: o.order_number, status: o.order_status, at: o.shopify_created_at }
      for (const key of keys(o.shopify_customer_id, o.phone, o.email)) byKey.set(key, [...(byKey.get(key) ?? []), order])
    }
    if (data.length < 1000) break
  }
  return checkouts.map((c) => {
    const from = new Date(c.createdAt).getTime() - DAY
    const orders = keys(c.customerId, c.phone, c.email)
      .flatMap((k) => byKey.get(k) ?? [])
      .filter((o) => new Date(o.at).getTime() >= from)
      .sort((a, b) => Number(a.status === "cancelled") - Number(b.status === "cancelled") || a.at.localeCompare(b.at))
    return { ...c, order: orders[0] ?? null }
  })
}

const keys = (customer: number | null, phone: string | null, email: string | null) =>
  [customer && `c${customer}`, phone && `p${phone}`, email && `e${email.toLowerCase()}`].filter((k): k is string => Boolean(k))
