import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { PageHeader } from "@/components/stat-card"
import { buttonVariants } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"
import { MOVE_KINDS } from "@/lib/inventory"
import { cn } from "@/lib/utils"

import { MOVE_FIELDS, MoveList, type MoveRow } from "../move-list"

export const metadata: Metadata = { title: "Stock history" }

const PAGE_SIZE = 100

export default function HistoryPage({ searchParams }: PageProps<"/inventory/history">) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader title="Stock history" description="Every change in stock since 25 December 2026, and why." />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <History searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

async function History({ searchParams }: { searchParams: PageProps<"/inventory/history">["searchParams"] }) {
  const params = await searchParams
  const kind = typeof params.kind === "string" && Object.hasOwn(MOVE_KINDS, params.kind) ? params.kind : ""
  const page = Math.max(1, Math.floor(Number(params.page)) || 1)
  const { supabase, business } = await requireBusiness()
  let query = supabase
    .from("stock_moves")
    .select(`${MOVE_FIELDS}, products(id, title, variant_title, image_url)`, { count: "exact" })
    .eq("business_id", business.id)
  if (kind) query = query.eq("kind", kind)
  const { data, count, error } = await query
    .order("created_at", { ascending: false })
    .order("id")
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
  if (error && error.code !== "PGRST103") throw new Error(error.message)
  const moves = (data ?? []) as unknown as MoveRow[]
  const href = (k: string, p = 1) => `/inventory/history?${new URLSearchParams({ kind: k, page: String(p) })}`

  return (
    <>
      <nav aria-label="Kind of change" className="flex flex-wrap gap-2">
        {[["", "Everything"], ...Object.entries(MOVE_KINDS)].map(([value, label]) => (
          <Link
            key={value}
            href={href(value)}
            aria-current={value === kind ? "true" : undefined}
            className={cn(buttonVariants({ variant: value === kind ? "default" : "outline", size: "sm" }))}
          >
            {label}
          </Link>
        ))}
      </nav>
      <section className="overflow-hidden rounded-xl border bg-background">
        {moves.length ? (
          <MoveList moves={moves} />
        ) : (
          <p className="px-6 py-14 text-center text-sm text-muted-foreground">Nothing here yet. Sales, purchases and returns show up on their own.</p>
        )}
      </section>
      {(count ?? 0) > PAGE_SIZE && (
        <nav className="flex justify-end gap-2" aria-label="Pages">
          {page > 1 && (
            <Link href={href(kind, page - 1)} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
              Newer
            </Link>
          )}
          {page * PAGE_SIZE < (count ?? 0) && (
            <Link href={href(kind, page + 1)} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
              Older
            </Link>
          )}
        </nav>
      )}
    </>
  )
}
