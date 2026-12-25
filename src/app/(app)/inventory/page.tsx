import { AlertTriangleIcon, BoxesIcon, PackageXIcon, PlusIcon, WalletIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { PageHeader, StatCard } from "@/components/stat-card"
import { buttonVariants } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"
import { formatTaka } from "@/lib/orders"

import { ProductsView, SyncProductsButton } from "./products-view"

export const metadata: Metadata = { title: "Inventory" }
export const maxDuration = 300

const PAGE_SIZE = 50
const SORTS = {
  newest: { column: "shopify_created_at", ascending: false },
  name: { column: "title", ascending: true },
  stock: { column: "stock", ascending: true },
  value: { column: "stock_value", ascending: false },
  sold: { column: "sold_30", ascending: false },
} as const
const SHOW = ["active", "low", "out", "no-cost", "draft", "archived"]

export default function InventoryPage({ searchParams }: PageProps<"/inventory">) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Products"
        description="Everything you sell, the same as in Shopify."
        actions={
          <div className="flex gap-2">
            <SyncProductsButton />
            <Link href="/inventory/products/new" className={buttonVariants()}>
              <PlusIcon />
              Add product
            </Link>
          </div>
        }
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Products searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

async function Products({ searchParams }: { searchParams: PageProps<"/inventory">["searchParams"] }) {
  const params = await searchParams
  const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 80) : "")
  const q = text(params.q)
  const show = SHOW.includes(text(params.show)) ? text(params.show) : "active"
  const type = text(params.type)
  const sort = Object.hasOwn(SORTS, text(params.sort)) ? (text(params.sort) as keyof typeof SORTS) : "newest"
  const page = Math.max(1, Math.floor(Number(params.page)) || 1)

  const { supabase, business } = await requireBusiness()
  let query = supabase.from("product_list").select("*", { count: "exact" }).eq("business_id", business.id)
  if (show === "archived" || show === "draft") query = query.eq("status", show)
  else query = query.eq("status", "active")
  if (show === "low" || show === "out") query = query.eq("stock_state", show)
  if (show === "no-cost") query = query.is("cost", null)
  if (type) query = query.eq("product_type", type)
  for (const word of q.replace(/[,()*%\\]/g, " ").split(/\s+/).filter(Boolean)) query = query.ilike("title", `%${word}%`)

  const [{ data: products, count, error }, { data: totals }, { data: types }] = await Promise.all([
    query
      .order(SORTS[sort].column, { ascending: SORTS[sort].ascending })
      .order("id")
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1),
    supabase.from("product_totals").select("*").eq("business_id", business.id).maybeSingle(),
    supabase.from("products").select("product_type").eq("business_id", business.id).neq("status", "deleted").limit(5000),
  ])
  if (error && error.code !== "PGRST103") throw new Error(error.message)

  return (
    <>
      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Pieces in stock"
          icon={BoxesIcon}
          value={Number(totals?.pieces ?? 0).toLocaleString("en-US")}
          note={`${totals?.products ?? 0} active products`}
        />
        <StatCard
          label="Stock value"
          icon={WalletIcon}
          value={formatTaka(Math.round(Number(totals?.cost_value ?? 0)))}
          note={`At cost. Sells for ${formatTaka(Math.round(Number(totals?.sale_value ?? 0)))}`}
        />
        <StatCard
          label="Low stock"
          icon={AlertTriangleIcon}
          value={totals?.low ?? 0}
          note="At or under their low stock level"
          href="/inventory?show=low"
          tone={totals?.low ? "warning" : "default"}
        />
        <StatCard
          label="Sold out"
          icon={PackageXIcon}
          value={totals?.sold_out ?? 0}
          note="Still active in Shopify"
          href="/inventory?show=out"
          tone={totals?.sold_out ? "warning" : "default"}
        />
      </section>
      <ProductsView
        key={`${show}|${type}|${sort}|${page}|${q}`}
        products={products ?? []}
        total={count ?? 0}
        page={page}
        pageSize={PAGE_SIZE}
        filters={{ q, show, type, sort }}
        types={[...new Set((types ?? []).map((t) => t.product_type).filter(Boolean))].sort()}
        noCost={Number(totals?.no_cost ?? 0)}
      />
    </>
  )
}
