import { PlusIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { PageHeader } from "@/components/stat-card"
import { buttonVariants } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { requireBusiness } from "@/lib/dal"
import { formatDay } from "@/lib/finance"
import { formatTaka } from "@/lib/orders"

export const metadata: Metadata = { title: "Purchases" }

export default function PurchasesPage() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Purchases"
        description="What you bought, what arrived and what you still owe."
        actions={
          <Link href="/inventory/purchases/new" className={buttonVariants()}>
            <PlusIcon />
            Add purchase
          </Link>
        }
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Purchases />
      </Suspense>
    </div>
  )
}

async function Purchases() {
  const { supabase, business } = await requireBusiness()
  const { data, error } = await supabase
    .from("purchase_list")
    .select("*")
    .eq("business_id", business.id)
    .order("purchased_on", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(500)
  if (error) throw new Error(error.message)
  const due = data.reduce((t, p) => t + Math.max(p.total - p.paid, 0), 0)

  return (
    <section className="overflow-hidden rounded-xl border bg-background">
      {data.length === 0 ? (
        <p className="px-6 py-14 text-center text-sm text-muted-foreground">
          No purchases yet. Add the next one here, and its products go into stock when they arrive.
        </p>
      ) : (
        <>
          <p className="border-b px-4 py-3 text-sm text-muted-foreground">
            {data.length} purchase{data.length === 1 ? "" : "s"} · {formatTaka(due)} still to pay
          </p>
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Supplier</TableHead>
                <TableHead>Date</TableHead>
                <TableHead className="text-right">Arrived</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead className="text-right">Paid</TableHead>
                <TableHead className="pr-4 text-right">To pay</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.map((p) => (
                <TableRow key={p.id} className="relative">
                  <TableCell className="pl-4 font-medium">
                    <Link href={`/inventory/purchases/${p.id}`} className="after:absolute after:inset-0 hover:underline">
                      {p.supplier}
                    </Link>
                    {p.note && <span className="block max-w-64 truncate text-xs font-normal text-muted-foreground">{p.note}</span>}
                  </TableCell>
                  <TableCell>{formatDay(p.purchased_on)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {p.received} of {p.pieces}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatTaka(p.total)}</TableCell>
                  <TableCell className="text-right text-muted-foreground tabular-nums">{formatTaka(p.paid)}</TableCell>
                  <TableCell className="pr-4 text-right font-medium tabular-nums">
                    {p.total - p.paid > 0 ? formatTaka(p.total - p.paid) : "-"}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </>
      )}
    </section>
  )
}
