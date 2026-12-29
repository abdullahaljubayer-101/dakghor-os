import { MailIcon, RepeatIcon, UsersIcon } from "lucide-react"
import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader, StatCard } from "@/components/stat-card"
import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"
import { normalizeBdPhone } from "@/lib/orders"

import { CustomerForm } from "./customer-form"
import { CustomersView, SyncCustomersButton } from "./customers-view"

export const metadata: Metadata = { title: "Customers" }
export const maxDuration = 300

const PAGE_SIZE = 50
const SORTS = { newest: "shopify_created_at", last: "last_order_at", orders: "orders", spent: "spent" } as const
const SHOW = ["all", "returning", "no-orders", "subscribed"]

export default function CustomersPage({ searchParams }: PageProps<"/customers">) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Customers"
        description="The same list as in Shopify. A customer is recognised by their email or phone number."
        actions={
          <div className="flex gap-2">
            <SyncCustomersButton />
            <CustomerForm />
          </div>
        }
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Customers searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

async function Customers({ searchParams }: { searchParams: PageProps<"/customers">["searchParams"] }) {
  const params = await searchParams
  const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 80) : "")
  const q = text(params.q)
  const show = SHOW.includes(text(params.show)) ? text(params.show) : "all"
  const sort = Object.hasOwn(SORTS, text(params.sort)) ? (text(params.sort) as keyof typeof SORTS) : "newest"
  const page = Math.max(1, Math.floor(Number(params.page)) || 1)

  const { supabase, business } = await requireBusiness()
  let query = supabase.from("customer_list").select("*", { count: "exact" }).eq("business_id", business.id)
  if (show === "returning") query = query.gt("orders", 1)
  if (show === "no-orders") query = query.eq("orders", 0)
  if (show === "subscribed") query = query.eq("email_marketing", "SUBSCRIBED")
  // Without the characters that have a meaning in the filter. A number is found with or without +88.
  const term = normalizeBdPhone(q) ?? q.replace(/[,()*%\\"]/g, " ").trim()
  if (term) query = query.or(["name", "email", "phone", "address_phone"].map((c) => `${c}.ilike.*${term}*`).join())

  const [{ data: customers, count, error }, { data: totals }] = await Promise.all([
    query
      .order(SORTS[sort], { ascending: false, nullsFirst: false })
      .order("id")
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    supabase.from("customer_totals").select("*").eq("business_id", business.id).maybeSingle(),
  ])
  if (error && error.code !== "PGRST103") throw new Error(error.message)

  return (
    <>
      <section className="grid gap-3 sm:grid-cols-3">
        <StatCard label="Customers" icon={UsersIcon} value={totals?.customers ?? 0} note={`${totals?.no_orders ?? 0} without an order`} />
        <StatCard
          label="Came back"
          icon={RepeatIcon}
          value={totals?.returning_customers ?? 0}
          note="Ordered more than once"
          href="/customers?show=returning"
        />
        <StatCard
          label="Email subscribers"
          icon={MailIcon}
          value={totals?.subscribers ?? 0}
          note="Agreed to marketing emails"
          href="/customers?show=subscribed"
        />
      </section>
      <CustomersView
        key={`${show}|${sort}|${page}|${q}`}
        customers={customers ?? []}
        total={count ?? 0}
        page={page}
        pageSize={PAGE_SIZE}
        filters={{ q, show, sort }}
      />
    </>
  )
}
