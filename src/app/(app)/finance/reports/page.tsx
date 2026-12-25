import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { PageHeader, StatCard } from "@/components/stat-card"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatMonth } from "@/lib/finance"
import { loadReports } from "@/lib/finance-data"
import { cn } from "@/lib/utils"

import { percent, ReportNotes, signed, Statement } from "../statement"

export const metadata: Metadata = { title: "Reports" }

export default function ReportsPage({ searchParams }: PageProps<"/finance/reports">) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader title="Reports" description="Profit and loss by month since October 2024." />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <ReportsContent searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

async function ReportsContent({ searchParams }: { searchParams: PageProps<"/finance/reports">["searchParams"] }) {
  const { month } = await searchParams
  const reports = await loadReports()
  const report = reports.find((r) => r.month.slice(0, 7) === month) ?? reports[0]
  if (!report) {
    return <p className="rounded-xl border bg-background px-6 py-14 text-center text-sm text-muted-foreground">No sales or entries yet.</p>
  }

  return (
    <>
      <section className="overflow-hidden rounded-xl border bg-background">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="pl-4">Month</TableHead>
              <TableHead className="text-right">Orders</TableHead>
              <TableHead className="text-right">Net sales</TableHead>
              <TableHead className="text-right">Product cost</TableHead>
              <TableHead className="text-right">Gross profit</TableHead>
              <TableHead className="text-right">Expenses</TableHead>
              <TableHead className="text-right">Net profit</TableHead>
              <TableHead className="pr-4 text-right">Margin</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {reports.map((r) => (
              <TableRow key={r.month} className={cn("relative", r === report && "bg-muted/50")}>
                <TableCell className="pl-4 font-medium">
                  <Link
                    href={`/finance/reports?month=${r.month.slice(0, 7)}`}
                    scroll={false}
                    aria-current={r === report ? "true" : undefined}
                    className="after:absolute after:inset-0 hover:underline"
                  >
                    {formatMonth(r.month)}
                    {r.missingCost > 0 && <span title="Not complete yet"> *</span>}
                  </Link>
                </TableCell>
                <TableCell className="text-right tabular-nums">{r.delivered + r.old.orders}</TableCell>
                <TableCell className="text-right tabular-nums">{signed(r.netSales)}</TableCell>
                <TableCell className="text-right text-muted-foreground tabular-nums">{signed(-r.productCost)}</TableCell>
                <TableCell className="text-right tabular-nums">{signed(r.grossProfit)}</TableCell>
                <TableCell className="text-right text-muted-foreground tabular-nums">{signed(-r.totalExpenses)}</TableCell>
                <TableCell className={cn("text-right font-semibold tabular-nums", r.netProfit < 0 && "text-red-700")}>
                  {signed(r.netProfit)}
                </TableCell>
                <TableCell className="pr-4 text-right tabular-nums">{percent(r.netMargin)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {reports.some((r) => r.missingCost > 0) && (
          <p className="border-t px-4 py-2 text-xs text-muted-foreground">* Not complete yet. Open the month to see what is missing.</p>
        )}
      </section>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:items-start">
        <section className="overflow-hidden rounded-xl border bg-background">
          <h2 className="border-b px-4 py-3 font-semibold">{formatMonth(report.month)}</h2>
          <ReportNotes report={report} />
          <Statement report={report} />
        </section>
        <section className="grid gap-3 sm:grid-cols-2">
          <StatCard
            label="Gross margin"
            value={percent(report.grossMargin)}
            note="Gross profit out of net sales"
          />
          <StatCard label="Net margin" value={percent(report.netMargin)} note="Net profit out of net sales" />
          <StatCard
            label="Average order"
            value={report.averageOrder === null ? "-" : signed(Math.round(report.averageOrder))}
            note={report.delivered ? "Collected per delivered order" : "Received per order, after courier charges"}
          />
          <StatCard
            label="Return rate"
            value={percent(report.returnRate)}
            note={report.delivered ? `${report.returned} returned, ${report.delivered} delivered` : "Not in the old sheets"}
          />
          <StatCard
            label="Return on boosting"
            value={report.roas === null ? "-" : `${report.roas.toFixed(1)}×`}
            note="Net sales for each taka spent on boosting"
          />
          <StatCard
            label="Courier cost"
            value={percent(report.sales.online > 0 ? report.courier.total / report.sales.online : null)}
            note={report.delivered ? `${signed(report.courier.total)} out of online sales` : "Not in the old sheets"}
          />
        </section>
      </div>
    </>
  )
}
