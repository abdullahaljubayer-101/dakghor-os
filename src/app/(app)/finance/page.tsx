import { BanknoteIcon, PiggyBankIcon, UserIcon, WalletIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { PageHeader, StatCard } from "@/components/stat-card"
import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"
import { formatDay, formatMonth, todayDhaka } from "@/lib/finance"
import { loadFunds, loadReports } from "@/lib/finance-data"

import { AddEntryButton } from "./entry-dialog"
import { EntryList } from "./entry-list"
import { FundSettings } from "./fund-settings"
import { Money, ReportNotes, Statement } from "./statement"

export const metadata: Metadata = { title: "Finance" }

export default function FinancePage() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Suspense
        fallback={
          <>
            <PageHeader title="Finance" description="Your money, who holds it and what you earned." />
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-32 rounded-xl" />
              ))}
            </div>
            <Skeleton className="h-96 rounded-xl" />
          </>
        }
      >
        <FinanceContent />
      </Suspense>
    </div>
  )
}

async function FinanceContent() {
  const { supabase, business } = await requireBusiness()
  const [funds, reports, recent] = await Promise.all([
    loadFunds(),
    loadReports(),
    supabase
      .from("finance_entries")
      .select("*")
      .eq("business_id", business.id)
      .eq("source", "book")
      .order("entry_date", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(8),
  ])
  if (recent.error) throw new Error(recent.error.message)
  const { accounts, settings } = funds
  if (!settings) return <PageHeader title="Finance" description="The cash book isn't set up yet." />

  const options = { accounts, partners: settings.partners, startsOn: settings.starts_on }
  const thisMonth = todayDhaka().slice(0, 7)
  const report = reports.find((r) => r.month.startsWith(thisMonth))

  return (
    <>
      <PageHeader
        title="Finance"
        description={`Cash book since ${formatDay(settings.starts_on)}.`}
        actions={<AddEntryButton {...options} />}
      />

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard label="Total money" icon={WalletIcon} value={<Money amount={funds.total} />} note="Everyone's funds together" tone="positive" />
        {accounts.map((a) => (
          <StatCard
            key={a.id}
            label={`${a.name}'s fund`}
            icon={UserIcon}
            value={<Money amount={a.balance} />}
            href={`/finance/cash-book?fund=${a.id}`}
            tone={a.balance < 0 ? "warning" : "default"}
          />
        ))}
        <StatCard
          label="Operating fund"
          icon={BanknoteIcon}
          value={<Money amount={funds.operating} />}
          note="Total money without the reserve"
          tone={funds.operating < 0 ? "warning" : "default"}
        />
        <StatCard
          label="Reserve fund"
          icon={PiggyBankIcon}
          value={<Money amount={funds.reserve} />}
          note="Set aside, held within the funds above"
          href="/finance/cash-book?kind=reserve"
        />
      </section>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-2 lg:items-start">
        <section className="overflow-hidden rounded-xl border bg-background">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <h2 className="font-semibold">{formatMonth(`${thisMonth}-01`)}</h2>
            <Link href="/finance/reports" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
              All reports
            </Link>
          </div>
          {report ? (
            <>
              <ReportNotes report={report} />
              <Statement report={report} />
            </>
          ) : (
            <p className="px-6 py-14 text-center text-sm text-muted-foreground">Nothing sold or spent this month yet.</p>
          )}
        </section>

        <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
          <section className="overflow-hidden rounded-xl border bg-background">
            <div className="flex items-center justify-between border-b px-4 py-3">
              <h2 className="font-semibold">Latest entries</h2>
              <Link href="/finance/cash-book" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
                Cash book
              </Link>
            </div>
            {recent.data.length ? (
              <EntryList entries={recent.data} {...options} />
            ) : (
              <p className="px-6 py-14 text-center text-sm text-muted-foreground">
                No entries yet. The next Steadfast payout appears here on its own.
              </p>
            )}
          </section>

          <section className="rounded-xl border bg-background">
            <div className="border-b px-4 py-3">
              <h2 className="font-semibold">Automatic entries</h2>
              <p className="text-sm text-muted-foreground">Payouts and bKash orders are recorded for you.</p>
            </div>
            <FundSettings
              key={`${settings.payout_account_id}-${settings.bkash_account_id}`}
              accounts={accounts}
              payoutAccountId={settings.payout_account_id ?? ""}
              bkashAccountId={settings.bkash_account_id ?? ""}
            />
          </section>
        </div>
      </div>
    </>
  )
}
