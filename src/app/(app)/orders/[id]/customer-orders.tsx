import Link from "next/link"

import { OrderStatusBadge } from "@/components/status-badges"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { requireBusiness } from "@/lib/dal"
import { formatTaka } from "@/lib/orders"

const dateFmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Asia/Dhaka" })
const SHOWN = 10

/** The other orders from the same phone number, new and old. */
export async function CustomerOrders({ orderId, phone }: { orderId: string; phone: string }) {
  const { supabase, business } = await requireBusiness()
  const others = () => supabase.from("orders").select("id", { count: "exact", head: true }).eq("business_id", business.id).eq("phone", phone).neq("id", orderId)
  const [{ data: orders }, { count: cancelled }, { count: total }] = await Promise.all([
    supabase
      .from("orders")
      .select("id, order_number, shopify_created_at, total_amount, order_status")
      .eq("business_id", business.id)
      .eq("phone", phone)
      .neq("id", orderId)
      .order("shopify_created_at", { ascending: false })
      .limit(SHOWN),
    others().eq("order_status", "cancelled"),
    others(),
  ])
  if (!orders?.length) return null
  const count = total ?? orders.length

  return (
    <Card>
      <CardHeader>
        <CardTitle>Other orders of this customer</CardTitle>
        <p className="text-sm text-muted-foreground">
          {count} order{count === 1 ? "" : "s"}
          {cancelled ? `, ${cancelled} cancelled` : ""}
        </p>
      </CardHeader>
      <CardContent className="grid divide-y text-sm">
        {orders.map((o) => (
          <div key={o.id} className="flex items-center justify-between gap-3 py-2 first:pt-0 last:pb-0">
            <div className="min-w-0">
              <Link href={`/orders/${o.id}`} className="font-medium underline-offset-4 hover:underline">
                {o.order_number}
              </Link>
              <p className="text-xs text-muted-foreground">{dateFmt.format(new Date(o.shopify_created_at))}</p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <OrderStatusBadge status={o.order_status} />
              <span className="tabular-nums">{formatTaka(Number(o.total_amount))}</span>
            </div>
          </div>
        ))}
        {count > SHOWN && (
          <Link href={`/orders?q=${phone}&age=all`} className="pt-2 underline underline-offset-4">
            See all
          </Link>
        )}
      </CardContent>
    </Card>
  )
}
