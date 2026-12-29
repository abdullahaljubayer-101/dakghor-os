import { ArrowLeftIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { z } from "zod"

import { StatCard } from "@/components/stat-card"
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/status-badges"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { requireBusiness } from "@/lib/dal"
import { formatTaka, steadfastConsignmentUrl } from "@/lib/orders"
import { dateTimeFmt, parcelStatusLabel } from "@/lib/stats"
import { cn } from "@/lib/utils"

import { PayoutStatus } from "../../payout-status"
import { Money } from "../../statement"

export const metadata: Metadata = { title: "Payout" }

export default function PayoutPage({ params }: PageProps<"/finance/payouts/[id]">) {
  return (
    <div className="grid gap-6">
      <Link
        href="/finance/payouts"
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" />
        All payouts
      </Link>
      <Suspense fallback={<Skeleton className="h-96 w-full rounded-xl" />}>
        <PayoutDetail params={params} />
      </Suspense>
    </div>
  )
}

const PARCEL_STYLES: Record<string, string> = {
  delivered: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  partial_delivered: "bg-amber-50 text-amber-700 ring-amber-600/20",
  cancelled: "bg-zinc-100 text-zinc-600 ring-zinc-500/20",
}

async function PayoutDetail({ params }: { params: PageProps<"/finance/payouts/[id]">["params"] }) {
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()

  const { supabase, business } = await requireBusiness()
  const [{ data: payout }, { data: items, error }] = await Promise.all([
    supabase.from("steadfast_payouts").select("*").eq("business_id", business.id).eq("id", id).maybeSingle(),
    supabase
      .from("steadfast_payout_items")
      .select("*, orders(id, order_number, customer_name, total_amount, payment_status, order_status)")
      .eq("payout_id", id)
      .order("invoice"),
  ])
  if (!payout) notFound()
  if (error) throw new Error(error.message)

  const counts = {
    delivered: items.filter((i) => i.delivery_status === "delivered").length,
    partial: items.filter((i) => i.delivery_status === "partial_delivered").length,
    returned: items.filter((i) => i.delivery_status === "cancelled").length,
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{payout.payment_id}</h1>
        <PayoutStatus status={payout.status_label} />
      </div>
      <p className="-mt-4 text-sm text-muted-foreground">
        {payout.paid_at ? `Paid ${dateTimeFmt.format(new Date(payout.paid_at))}` : "Not paid yet"}
        {payout.method ? ` · ${payout.method}` : ""} · {counts.delivered} delivered
        {counts.partial ? `, ${counts.partial} partly delivered` : ""}
        {counts.returned ? `, ${counts.returned} returned` : ""}
      </p>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Cash collected" value={<Money amount={Number(payout.collected)} />} />
        <StatCard label="Delivery charges" value={<Money amount={-Number(payout.delivery_charges)} />} />
        <StatCard label="COD charge" value={<Money amount={-Number(payout.cod_charge)} />} />
        <StatCard label="You received" value={<Money amount={Number(payout.received)} />} tone="positive" />
      </section>

      <section className="overflow-hidden rounded-xl border bg-background">
        <div className="flex items-center justify-between border-b px-4 py-3">
          <h2 className="font-semibold">Parcels</h2>
          <p className="text-sm text-muted-foreground">{items.length}</p>
        </div>
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="pl-4">Order</TableHead>
              <TableHead className="hidden sm:table-cell">Consignment</TableHead>
              <TableHead className="hidden md:table-cell">Customer</TableHead>
              <TableHead>Parcel</TableHead>
              <TableHead className="text-right">COD</TableHead>
              <TableHead className="hidden text-right sm:table-cell">Delivery</TableHead>
              <TableHead className="hidden text-right sm:table-cell">COD charge</TableHead>
              <TableHead className="hidden pr-4 lg:table-cell">In DakghorOS</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((item) => (
              <TableRow key={item.id}>
                <TableCell className="pl-4 font-medium">
                  {item.orders ? (
                    <Link href={`/orders/${item.orders.id}`} className="underline-offset-4 hover:underline">
                      {item.invoice}
                    </Link>
                  ) : (
                    <span title="Not in DakghorOS">{item.invoice}</span>
                  )}
                </TableCell>
                <TableCell className="hidden sm:table-cell">
                  <a
                    href={steadfastConsignmentUrl(item.consignment_id)}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-[13px] underline-offset-4 hover:underline"
                  >
                    {item.consignment_id}
                  </a>
                </TableCell>
                <TableCell className="hidden max-w-48 truncate md:table-cell">{item.orders?.customer_name ?? "-"}</TableCell>
                <TableCell>
                  <span
                    className={cn(
                      "inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset",
                      PARCEL_STYLES[item.delivery_status] ?? "bg-muted text-muted-foreground ring-border",
                    )}
                  >
                    {parcelStatusLabel(item.delivery_status)}
                  </span>
                </TableCell>
                <TableCell
                  className={cn(
                    "text-right tabular-nums",
                    item.delivery_status === "cancelled" && "text-muted-foreground line-through",
                  )}
                  title={item.delivery_status === "cancelled" ? "Returned: nothing was collected" : undefined}
                >
                  {item.delivery_status === "cancelled" ? formatTaka(Number(item.cod_amount)) : <Money amount={Number(item.cod_amount)} />}
                </TableCell>
                <TableCell className="hidden text-right tabular-nums sm:table-cell">
                  <Money amount={-Number(item.delivery_charge)} />
                </TableCell>
                <TableCell className="hidden text-right tabular-nums sm:table-cell">
                  <Money amount={-Number(item.cod_charge)} />
                </TableCell>
                <TableCell className="hidden pr-4 lg:table-cell">
                  {item.orders ? (
                    <div className="flex gap-1.5">
                      <PaymentStatusBadge status={item.orders.payment_status} />
                      <OrderStatusBadge status={item.orders.order_status} />
                    </div>
                  ) : (
                    <span className="text-xs text-muted-foreground">Not in DakghorOS</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="border-t px-4 py-3 text-xs text-muted-foreground">
          Steadfast only gives the total charges of a payout, so each parcel&apos;s share is worked out from its area and
          value. Together they add up to exactly what Steadfast charged.
        </p>
      </section>
    </>
  )
}
