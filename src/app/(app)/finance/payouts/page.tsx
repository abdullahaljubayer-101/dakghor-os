import { BanknoteIcon, ClockIcon, ReceiptIcon, TruckIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { PageHeader, StatCard } from "@/components/stat-card"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { requireBusiness } from "@/lib/dal"
import { codAmount, formatTaka } from "@/lib/orders"
import { dateFmt, loadOrderFacts, loadPayouts, monthStartDhaka, sum } from "@/lib/stats"

import { PayoutStatus } from "../payout-status"
import { SyncButton } from "../sync-button"
import { Money } from "../statement"

export const metadata: Metadata = { title: "Payouts" }
export const maxDuration = 300

export default function PayoutsPage() {
  return (
    <div className="grid gap-6">
      <Suspense
        fallback={
          <>
            <PageHeader title="Payouts" description="What Steadfast collected, charged and paid you." />
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 4 }, (_, i) => (
                <Skeleton key={i} className="h-32 rounded-xl" />
              ))}
            </div>
            <Skeleton className="h-96 rounded-xl" />
          </>
        }
      >
        <PayoutsContent />
      </Suspense>
    </div>
  )
}

async function PayoutsContent() {
  const ctx = await requireBusiness()
  const [payouts, orders] = await Promise.all([loadPayouts(ctx), loadOrderFacts(ctx)])
  const paid = payouts.filter((p) => p.status_label === "paid")
  const monthStart = monthStartDhaka()
  const thisMonth = paid.filter((p) => (p.paid_at ?? "") >= monthStart)
  const awaiting = orders.filter((o) => o.order_status === "complete" && o.payment_status === "unpaid")
  const collected = sum(paid, (p) => p.collected)
  const fees = sum(paid, (p) => p.delivery_charges + p.cod_charge)

  return (
    <>
      <PageHeader
        title="Payouts"
        description="What Steadfast collected, charged and paid you. New payouts are checked every 3 hours."
        actions={<SyncButton disabled={!ctx.business.steadfast_connected || !ctx.business.shopify_connected} />}
      />

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Received this month"
          icon={BanknoteIcon}
          value={<Money amount={sum(thisMonth, (p) => p.received)} />}
          note={`${thisMonth.length} payout${thisMonth.length === 1 ? "" : "s"}`}
          tone="positive"
        />
        <StatCard
          label="Received in total"
          icon={ReceiptIcon}
          value={<Money amount={sum(paid, (p) => p.received)} />}
          note={`From ${formatTaka(collected)} collected`}
        />
        <StatCard
          label="Steadfast charges"
          icon={TruckIcon}
          value={<Money amount={-fees} />}
          note={collected ? `${((fees / collected) * 100).toFixed(1)}% of cash collected` : "Delivery and COD charges"}
        />
        <StatCard
          label="Waiting for payout"
          icon={ClockIcon}
          value={<Money amount={sum(awaiting, codAmount)} />}
          note={`${awaiting.length} delivered order${awaiting.length === 1 ? "" : "s"} still Unpaid`}
          href="/orders?status=complete&payment=unpaid"
          tone={awaiting.length ? "warning" : "default"}
        />
      </section>

      <section className="overflow-hidden rounded-xl border bg-background">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="font-semibold">All payouts</h2>
          <p className="text-sm text-muted-foreground">{payouts.length} from Steadfast</p>
        </div>
        {payouts.length === 0 ? (
          <p className="px-6 py-14 text-center text-sm text-muted-foreground">
            No payouts yet. Click Sync Order Status to load them from Steadfast.
          </p>
        ) : (
          <>
            {/* Desktop */}
            <Table className="hidden md:table">
              <TableHeader>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableHead className="pl-4">Statement</TableHead>
                  <TableHead>Paid</TableHead>
                  <TableHead className="text-right">Parcels</TableHead>
                  <TableHead className="text-right">Collected</TableHead>
                  <TableHead className="text-right">Delivery</TableHead>
                  <TableHead className="text-right">COD charge</TableHead>
                  <TableHead className="text-right">You received</TableHead>
                  <TableHead className="pr-4">Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payouts.map((p) => (
                  <TableRow key={p.id} className="relative">
                    <TableCell className="pl-4 font-medium">
                      <Link href={`/finance/payouts/${p.id}`} className="after:absolute after:inset-0 hover:underline">
                        {p.payment_id}
                      </Link>
                    </TableCell>
                    <TableCell className="text-muted-foreground">
                      {p.paid_at ? dateFmt.format(new Date(p.paid_at)) : "-"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{p.parcels}</TableCell>
                    <TableCell className="text-right tabular-nums"><Money amount={p.collected} /></TableCell>
                    <TableCell className="text-right tabular-nums">
                      <Money amount={-p.delivery_charges} />
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      <Money amount={-p.cod_charge} />
                    </TableCell>
                    <TableCell className="text-right font-semibold tabular-nums"><Money amount={p.received} /></TableCell>
                    <TableCell className="pr-4">
                      <PayoutStatus status={p.status_label} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            {/* Phone */}
            <ul className="divide-y md:hidden">
              {payouts.map((p) => (
                <li key={p.id}>
                  <Link href={`/finance/payouts/${p.id}`} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <p className="font-medium">{p.payment_id}</p>
                      <p className="text-xs text-muted-foreground">
                        {p.paid_at ? dateFmt.format(new Date(p.paid_at)) : "Not paid yet"} · {p.parcels} parcels ·{" "}
                        {formatTaka(p.collected)} collected
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold tabular-nums"><Money amount={p.received} /></p>
                      <PayoutStatus status={p.status_label} />
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>
    </>
  )
}
