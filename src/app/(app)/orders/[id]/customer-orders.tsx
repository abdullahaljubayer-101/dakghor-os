import Link from "next/link"

import { OrderStatusBadge } from "@/components/status-badges"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { requireBusiness } from "@/lib/dal"
import { formatTaka, OLD_SOURCES } from "@/lib/orders"

const dateFmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Asia/Dhaka" })

/** Orders of the same Shopify customer, or with the same phone number or email. Old orders have no Shopify customer. */
export async function CustomerOrders({
  title,
  customerId,
  phone,
  email,
  exceptId,
  oldOnly = false,
  limit = 10,
}: {
  title: string
  customerId?: number | null
  phone?: string | null
  email?: string | null
  exceptId?: string
  oldOnly?: boolean
  limit?: number
}) {
  const same = [
    customerId && `shopify_customer_id.eq.${customerId}`,
    phone && `phone.eq."${phone.replace(/["\\]/g, "")}"`,
    email && `email.eq."${email.replace(/["\\]/g, "")}"`,
  ].filter(Boolean)
  if (!same.length) return null
  const { supabase, business } = await requireBusiness()
  const find = (columns: string, head = false) => {
    let query = supabase.from("orders").select(columns, { count: "exact", head }).eq("business_id", business.id).or(same.join())
    if (exceptId) query = query.neq("id", exceptId)
    if (oldOnly) query = query.in("source", OLD_SOURCES)
    return query
  }
  const [{ data: orders, count: total }, { count: cancelled }] = await Promise.all([
    find("id, order_number, shopify_created_at, customer_name, total_amount, order_status")
      .order("shopify_created_at", { ascending: false })
      .limit(limit)
      .overrideTypes<
        { id: string; order_number: string; shopify_created_at: string; customer_name: string; total_amount: number; order_status: "pending" | "hold" | "processing" | "complete" | "cancelled" }[],
        { merge: false }
      >(),
    find("id", true).eq("order_status", "cancelled"),
  ])
  if (!orders?.length) return null
  const count = total ?? orders.length

  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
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
              <p className="truncate text-xs text-muted-foreground">
                {dateFmt.format(new Date(o.shopify_created_at))}
                {o.customer_name && ` · ${o.customer_name}`}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <OrderStatusBadge status={o.order_status} />
              <span className="tabular-nums">{formatTaka(Number(o.total_amount))}</span>
            </div>
          </div>
        ))}
        {count > orders.length && <p className="pt-2 text-muted-foreground">The newest {orders.length} are shown.</p>}
      </CardContent>
    </Card>
  )
}
