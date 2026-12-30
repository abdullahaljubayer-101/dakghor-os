import type { Metadata } from "next"
import { Suspense } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"
import { isOrderStatus, isPaymentStatus, LIVE_SOURCES, OLD_SOURCES } from "@/lib/orders"

import { OrdersView, type OrderAge } from "./orders-view"

export const metadata: Metadata = { title: "Orders" }
// Fetching every order the first time and syncing hundreds of statuses can take a while.
export const maxDuration = 300

const PAGE_SIZE = 50

export default function OrdersPage({ searchParams }: PageProps<"/orders">) {
  return (
    <Suspense fallback={<OrdersSkeleton />}>
      <OrdersContent searchParams={searchParams} />
    </Suspense>
  )
}

async function OrdersContent({ searchParams }: { searchParams: PageProps<"/orders">["searchParams"] }) {
  const params = await searchParams
  const q = typeof params.q === "string" ? params.q.trim().slice(0, 80) : ""
  const status = typeof params.status === "string" && isOrderStatus(params.status) ? params.status : null
  const payment = typeof params.payment === "string" && isPaymentStatus(params.payment) ? params.payment : null
  const age: OrderAge = params.age === "old" || params.age === "all" ? params.age : "new"
  const page = Math.max(1, Number(params.page) || 1)

  const { supabase, business } = await requireBusiness()
  // Strip characters that have meaning in PostgREST filters.
  const term = q.replace(/[,()*%\\]/g, " ").trim()

  // The same filters for the list and for the total amount.
  function filtered<T extends { eq: (c: string, v: string) => T; in: (c: string, v: string[]) => T; or: (f: string) => T }>(
    query: T,
    which: OrderAge = age,
  ): T {
    let next = query.eq("business_id", business.id)
    if (which !== "all") next = next.in("source", which === "old" ? OLD_SOURCES : LIVE_SOURCES)
    if (status) next = next.eq("order_status", status)
    if (payment) next = next.eq("payment_status", payment)
    if (term) next = next.or(`order_number.ilike.*${term}*,customer_name.ilike.*${term}*,phone.ilike.*${term}*,history->>number.ilike.*${term}*`)
    return next
  }

  const [{ data: orders, count, error }, totalAmount, { count: oldMatches }] = await Promise.all([
    filtered(supabase.from("orders").select("*", { count: "exact" }))
      .order("shopify_created_at", { ascending: false })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    sumAmounts(async (from, to) => {
      let query = filtered(supabase.from("orders").select("total_amount"))
      // Cancelled orders don't count towards the amount, unless that's what you're looking at.
      if (status !== "cancelled") query = query.neq("order_status", "cancelled")
      return query.order("id").range(from, to)
    }),
    // A search in the new orders also says how many old ones match.
    age === "new" && term
      ? filtered(supabase.from("orders").select("id", { count: "exact", head: true }), "old")
      : { count: 0 },
  ])
  if (error) throw new Error(error.message)

  return (
    <OrdersView
      orders={orders}
      total={count ?? 0}
      totalAmount={totalAmount}
      page={page}
      pageSize={PAGE_SIZE}
      q={q}
      status={status}
      payment={payment}
      age={age}
      oldMatches={oldMatches ?? 0}
      company={{ name: business.name, website: business.website ?? "", footer: business.invoice_footer ?? "" }}
      shopifyConnected={business.shopify_connected}
      steadfastConnected={business.steadfast_connected}
      firstFetchDone={Boolean(business.shopify_last_order_created_at)}
    />
  )
}

/** Adds up total_amount 1000 rows at a time (the most Supabase returns in one go), four of those at once. */
async function sumAmounts(
  fetchRange: (from: number, to: number) => PromiseLike<{ data: { total_amount: number }[] | null; error: { message: string } | null }>,
): Promise<number> {
  let sum = 0
  for (let from = 0; ; from += 4000) {
    // The first thousand on its own: most lists are shorter than that.
    const starts = from === 0 ? [0] : [0, 1000, 2000, 3000].map((n) => from - 3000 + n)
    const parts = await Promise.all(starts.map((start) => fetchRange(start, start + 999)))
    for (const { data, error } of parts) {
      if (error) throw new Error(error.message)
      for (const row of data ?? []) sum += Number(row.total_amount)
    }
    if ((parts.at(-1)?.data?.length ?? 0) < 1000) return sum
  }
}

function OrdersSkeleton() {
  return (
    <div className="grid gap-4">
      <div className="flex items-center justify-between">
        <Skeleton className="h-7 w-28" />
        <Skeleton className="h-8 w-64" />
      </div>
      <Skeleton className="h-9 w-full" />
      {Array.from({ length: 8 }, (_, i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  )
}
