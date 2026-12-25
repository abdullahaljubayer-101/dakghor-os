import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { PageHeader } from "@/components/stat-card"
import { buttonVariants } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"
import { entryChange, isEntryKind } from "@/lib/finance"
import { loadFunds } from "@/lib/finance-data"

import { AddEntryButton } from "../entry-dialog"
import { EntryList } from "../entry-list"
import { signed } from "../statement"
import { CashBookFilters } from "./filters"

export const metadata: Metadata = { title: "Cash book" }

const PAGE_SIZE = 100

export default function CashBookPage({ searchParams }: PageProps<"/finance/cash-book">) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Suspense
        fallback={
          <>
            <PageHeader title="Cash book" description="Every taka in and out." />
            <Skeleton className="h-96 rounded-xl" />
          </>
        }
      >
        <CashBookContent searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

async function CashBookContent({ searchParams }: { searchParams: PageProps<"/finance/cash-book">["searchParams"] }) {
  const params = await searchParams
  const { supabase, business } = await requireBusiness()
  const { accounts, settings } = await loadFunds()
  if (!settings) return <PageHeader title="Cash book" description="The cash book isn't set up yet." />

  const month = typeof params.month === "string" && /^20\d\d-(0[1-9]|1[0-2])$/.test(params.month) ? params.month : ""
  const fund = accounts.find((a) => a.id === params.fund)?.id ?? ""
  const kind = isEntryKind(params.kind) ? params.kind : ""
  const page = Math.max(1, Math.floor(Number(params.page)) || 1)

  let query = supabase.from("finance_entries").select("*", { count: "exact" }).eq("business_id", business.id)
  if (month) {
    const [y, m] = month.split("-").map(Number)
    const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`
    query = query.gte("entry_date", `${month}-01`).lt("entry_date", next)
  }
  if (fund) query = query.or(`account_id.eq.${fund},to_account_id.eq.${fund}`)
  if (kind) query = query.eq("kind", kind)
  const { data: entries, count, error } = await query
    .order("entry_date", { ascending: false })
    .order("created_at", { ascending: false })
    .order("id")
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)
  // Past the last page is just an empty list.
  if (error && error.code !== "PGRST103") throw new Error(error.message)

  const rows = entries ?? []
  const total = count ?? 0
  const changes = rows.map((e) => entryChange(e, fund || undefined))
  const moneyIn = changes.reduce((t, c) => t + Math.max(c, 0), 0)
  const moneyOut = changes.reduce((t, c) => t + Math.min(c, 0), 0)
  const options = { accounts, partners: settings.partners, startsOn: settings.starts_on }
  const pageHref = (p: number) => `/finance/cash-book?${new URLSearchParams({ month, fund, kind, page: String(p) })}`

  return (
    <>
      <PageHeader title="Cash book" description="Every taka in and out." actions={<AddEntryButton {...options} />} />
      <CashBookFilters month={month} fund={fund} kind={kind} accounts={accounts} startsOn={settings.starts_on} />
      <section className="overflow-hidden rounded-xl border bg-background">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b px-4 py-3 text-sm">
          <h2 className="text-base font-semibold">
            {total} {total === 1 ? "entry" : "entries"}
          </h2>
          <p className="text-muted-foreground tabular-nums">
            In {signed(moneyIn)} · Out {signed(-moneyOut)}
            {total > PAGE_SIZE && " on this page"}
          </p>
        </div>
        {rows.length ? (
          <EntryList entries={rows} accountId={fund || undefined} {...options} />
        ) : (
          <p className="px-6 py-14 text-center text-sm text-muted-foreground">
            {month || fund || kind ? "No entries match." : "No entries yet. The next Steadfast payout appears here on its own."}
          </p>
        )}
      </section>
      {total > PAGE_SIZE && (
        <nav className="flex items-center justify-end gap-2" aria-label="Pages">
          {page > 1 && (
            <Link href={pageHref(page - 1)} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Newer
            </Link>
          )}
          {page * PAGE_SIZE < total && (
            <Link href={pageHref(page + 1)} className={buttonVariants({ variant: "outline", size: "sm" })}>
              Older
            </Link>
          )}
        </nav>
      )}
    </>
  )
}
