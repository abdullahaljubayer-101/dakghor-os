import type { Metadata } from "next"
import { Suspense } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"
import { isOrderStatus, isPaymentStatus } from "@/lib/orders"

import { OrdersView } from "./orders-view"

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
  const page = Math.max(1, Number(params.page) || 1)

  const { supabase, business } = await requireBusiness()

  let query = supabase
    .from("orders")
    .select("*", { count: "exact" })
    .eq("business_id", business.id)
    .order("shopify_created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
  if (status) query = query.eq("order_status", status)
  if (payment) query = query.eq("payment_status", payment)
  if (q) {
    // Strip characters that have meaning in PostgREST filters.
    const term = q.replace(/[,()*%\\]/g, " ").trim()
    if (term) query = query.or(`order_number.ilike.*${term}*,customer_name.ilike.*${term}*,phone.ilike.*${term}*`)
  }
  const { data: orders, count, error } = await query
  if (error) throw new Error(error.message)

  return (
    <OrdersView
      orders={orders}
      total={count ?? 0}
      page={page}
      pageSize={PAGE_SIZE}
      q={q}
      status={status}
      payment={payment}
      company={{ name: business.name, website: business.website ?? "", footer: business.invoice_footer ?? "" }}
      shopifyConnected={business.shopify_connected}
      steadfastConnected={business.steadfast_connected}
      firstFetchDone={Boolean(business.shopify_last_order_created_at)}
    />
  )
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
