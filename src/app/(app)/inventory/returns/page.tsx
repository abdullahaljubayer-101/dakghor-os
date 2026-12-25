import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { PageHeader } from "@/components/stat-card"
import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"
import { orderItems, steadfastConsignmentUrl } from "@/lib/orders"
import { dateFmt } from "@/lib/stats"

import { ReceiveReturn } from "./receive-return"

export const metadata: Metadata = { title: "Returns" }
export const maxDuration = 60

export default function ReturnsPage() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader title="Returns" description="Cancelled parcels on their way back. Their products go into stock when you press Received." />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Returns />
      </Suspense>
    </div>
  )
}

async function Returns() {
  const { supabase, business } = await requireBusiness()
  const fields = "id, order_number, customer_name, items, steadfast_consignment_id, steadfast_status, returned_at, updated_at"
  const [waiting, done] = await Promise.all([
    supabase.from("orders").select(fields).eq("business_id", business.id).eq("return_state", "waiting").order("shopify_created_at"),
    supabase
      .from("orders")
      .select(fields)
      .eq("business_id", business.id)
      .eq("return_state", "done")
      .order("returned_at", { ascending: false })
      .limit(30),
  ])
  const error = waiting.error ?? done.error
  if (error) throw new Error(error.message)

  return (
    <>
      <section className="overflow-hidden rounded-xl border bg-background">
        <h2 className="border-b px-4 py-3 text-base font-semibold">Waiting ({waiting.data!.length})</h2>
        {waiting.data!.length === 0 && (
          <p className="px-6 py-14 text-center text-sm text-muted-foreground">No parcels on their way back.</p>
        )}
        <ul className="divide-y">
          {waiting.data!.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
              <div className="min-w-0 flex-1 basis-60">
                <p>
                  <Link href={`/orders/${o.id}`} className="font-medium underline-offset-4 hover:underline">
                    {o.order_number}
                  </Link>{" "}
                  <span className="text-muted-foreground">
                    {o.customer_name}
                    {o.steadfast_status === "partial_delivered" && " · partly delivered"}
                  </span>
                </p>
                <p className="text-muted-foreground">
                  {orderItems(o)
                    .map((i) => `${i.name} × ${i.quantity}`)
                    .join(", ")}
                </p>
                {o.steadfast_consignment_id && (
                  <a
                    href={steadfastConsignmentUrl(o.steadfast_consignment_id)}
                    target="_blank"
                    rel="noreferrer"
                    className="font-mono text-xs text-muted-foreground underline underline-offset-4"
                  >
                    {o.steadfast_consignment_id}
                  </a>
                )}
              </div>
              <ReceiveReturn orderId={o.id} orderNumber={o.order_number} items={orderItems(o)} />
            </li>
          ))}
        </ul>
      </section>
      {done.data!.length > 0 && (
        <section className="overflow-hidden rounded-xl border bg-background">
          <h2 className="border-b px-4 py-3 text-base font-semibold">Received</h2>
          <ul className="divide-y">
            {done.data!.map((o) => (
              <li key={o.id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <Link href={`/orders/${o.id}`} className="font-medium underline-offset-4 hover:underline">
                  {o.order_number}
                </Link>
                <span className="text-muted-foreground">{o.returned_at && dateFmt.format(new Date(o.returned_at))}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
