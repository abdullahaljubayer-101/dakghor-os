import {
  AlertTriangleIcon,
  BanknoteIcon,
  ClockIcon,
  PackageCheckIcon,
  SendIcon,
  ShoppingBagIcon,
  TruckIcon,
  Undo2Icon,
  WalletIcon,
} from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { PageHeader, StatCard } from "@/components/stat-card"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"
import { codAmount, formatTaka, ORDER_STATUSES, steadfastChanges } from "@/lib/orders"
import { dateFmt, loadOrderFacts, loadPayouts, monthStartDhaka, sum } from "@/lib/stats"
import { cn } from "@/lib/utils"

import { SteadfastNotice } from "../orders/[id]/steadfast-notice"
import { DeletedInShopify } from "./deleted-in-shopify"
import { RefundedInShopify } from "./refunded-in-shopify"
import { RefundsDue } from "./refunds-due"

export const metadata: Metadata = { title: "Dashboard" }

export default function DashboardPage() {
  return (
    <div className="grid gap-6">
      <PageHeader title="Dashboard" description="How your orders and money stand right now." />
      <Suspense fallback={<DashboardSkeleton />}>
        <DashboardContent />
      </Suspense>
    </div>
  )
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`

async function DashboardContent() {
  const ctx = await requireBusiness()
  const [orders, payouts, { count: returns }, { data: stock }, { data: refunds }, { data: booked }, { data: deleted }, { data: refunded }] = await Promise.all([
    loadOrderFacts(ctx),
    loadPayouts(ctx),
    ctx.supabase.from("orders").select("id", { count: "exact", head: true }).eq("business_id", ctx.business.id).eq("return_state", "waiting"),
    ctx.supabase.from("product_totals").select("low, sold_out").eq("business_id", ctx.business.id).maybeSingle(),
    ctx.supabase
      .from("orders")
      .select("id, order_number, customer_name, phone, refund_due")
      .eq("business_id", ctx.business.id)
      .gt("refund_due", 0)
      .order("updated_at"),
    ctx.supabase
      .from("orders")
      .select("*")
      .eq("business_id", ctx.business.id)
      .eq("order_status", "processing")
      .not("booked", "is", null)
      .order("shopify_created_at"),
    ctx.supabase
      .from("orders")
      .select("id, order_number, customer_name, total_amount")
      .eq("business_id", ctx.business.id)
      .not("deleted_in_shopify_at", "is", null)
      .order("deleted_in_shopify_at"),
    ctx.supabase
      .from("orders")
      .select("id, order_number, customer_name, bkash_paid, refund_asked, steadfast_consignment_id")
      .eq("business_id", ctx.business.id)
      .gt("refund_asked", 0)
      .in("order_status", ["pending", "hold", "processing"])
      .order("updated_at"),
  ])

  // Orders that changed after they were sent, here or in Shopify.
  const toChange = (booked ?? []).flatMap((o) => {
    const changes = steadfastChanges(o)
    return changes.length ? [{ id: o.id, number: o.order_number, consignmentId: o.steadfast_consignment_id, changes }] : []
  })

  const live = orders.filter((o) => o.order_status !== "cancelled")
  const toSend = live.filter((o) => o.order_status === "pending" || o.order_status === "hold")
  const inDelivery = live.filter((o) => o.order_status === "processing")
  // Delivered COD orders Steadfast hasn't paid out yet.
  const awaitingPayout = live.filter((o) => o.order_status === "complete" && o.payment_status === "unpaid")

  const monthStart = monthStartDhaka()
  const thisMonth = live.filter((o) => o.shopify_created_at >= monthStart)
  const paidPayouts = payouts.filter((p) => p.status_label === "paid")
  const receivedThisMonth = paidPayouts.filter((p) => (p.paid_at ?? "") >= monthStart)
  const lastPayout = paidPayouts[0]

  const byStatus = ORDER_STATUSES.map((s) => ({
    ...s,
    count: orders.filter((o) => o.order_status === s.value).length,
  }))
  const maxCount = Math.max(1, ...byStatus.map((s) => s.count))

  return (
    <>
      {toChange.length > 0 && (
        <section className="grid gap-3">
          {toChange.map((o) => (
            <SteadfastNotice key={o.id} orderId={o.id} orderNumber={o.number} changes={o.changes} consignmentId={o.consignmentId} />
          ))}
        </section>
      )}
      {refunded && refunded.length > 0 && <RefundedInShopify orders={refunded} />}
      {deleted && deleted.length > 0 && <DeletedInShopify orders={deleted} />}
      {refunds && refunds.length > 0 && <RefundsDue orders={refunds} />}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="To send"
          icon={SendIcon}
          value={toSend.length}
          note={`${formatTaka(sum(toSend, (o) => o.total_amount))} · Pending and Hold`}
          href="/orders?status=pending"
          tone={toSend.length ? "warning" : "default"}
        />
        <StatCard
          label="In delivery"
          icon={TruckIcon}
          value={inDelivery.length}
          note={`${formatTaka(sum(inDelivery, (o) => o.total_amount))} with Steadfast`}
          href="/orders?status=processing"
        />
        <StatCard
          label="Waiting for payout"
          icon={ClockIcon}
          value={formatTaka(sum(awaitingPayout, codAmount))}
          note={`${plural(awaitingPayout.length, "delivered order")} not paid out yet`}
          href="/orders?status=complete&payment=unpaid"
        />
        <StatCard
          label="Last payout"
          icon={BanknoteIcon}
          value={lastPayout ? formatTaka(lastPayout.received) : "-"}
          note={
            lastPayout
              ? `${lastPayout.payment_id} · ${lastPayout.paid_at ? dateFmt.format(new Date(lastPayout.paid_at)) : ""}`
              : "Run Sync Order Status to load payouts"
          }
          href={lastPayout ? `/finance/payouts/${lastPayout.id}` : "/finance/payouts"}
          tone="positive"
        />
      </section>

      <section className="grid gap-3 sm:grid-cols-3">
        <StatCard
          label="Orders this month"
          icon={ShoppingBagIcon}
          value={thisMonth.length}
          note="Not counting cancelled"
        />
        <StatCard
          label="Sales this month"
          icon={PackageCheckIcon}
          value={formatTaka(sum(thisMonth, (o) => o.total_amount))}
          note="Order totals, not counting cancelled"
        />
        <StatCard
          label="Received this month"
          icon={WalletIcon}
          value={formatTaka(sum(receivedThisMonth, (p) => p.received))}
          note={`${plural(receivedThisMonth.length, "Steadfast payout")}`}
          href="/finance/payouts"
          tone="positive"
        />
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        <StatCard
          label="Parcels coming back"
          icon={Undo2Icon}
          value={returns ?? 0}
          note="Press Received when they arrive, to put them in stock"
          href="/inventory/returns"
          tone={returns ? "warning" : "default"}
        />
        <StatCard
          label="Low stock"
          icon={AlertTriangleIcon}
          value={stock?.low ?? 0}
          note={`${stock?.sold_out ?? 0} more sold out`}
          href="/inventory?show=low"
          tone={stock?.low ? "warning" : "default"}
        />
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Orders by status</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {byStatus.map((s) => (
              <Link
                key={s.value}
                href={`/orders?status=${s.value}`}
                className="group grid grid-cols-[6rem_1fr_3rem] items-center gap-3 text-sm"
              >
                <span className="text-muted-foreground group-hover:text-foreground">{s.label}</span>
                <span className="h-2 overflow-hidden rounded-full bg-muted">
                  <span
                    className={cn("block h-full rounded-full bg-foreground/70", s.value === "cancelled" && "bg-foreground/25")}
                    style={{ width: `${(s.count / maxCount) * 100}%` }}
                  />
                </span>
                <span className="text-right font-medium tabular-nums">{s.count}</span>
              </Link>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Recent payouts</CardTitle>
            <Link href="/finance/payouts" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
              View all
            </Link>
          </CardHeader>
          <CardContent className="grid gap-1">
            {payouts.length === 0 && (
              <p className="py-6 text-center text-sm text-muted-foreground">
                No payouts yet. Sync Order Status loads them from Steadfast.
              </p>
            )}
            {payouts.slice(0, 5).map((p) => (
              <Link
                key={p.id}
                href={`/finance/payouts/${p.id}`}
                className="-mx-2 flex items-center justify-between gap-3 rounded-md px-2 py-2 text-sm hover:bg-muted"
              >
                <div className="min-w-0">
                  <p className="font-medium">{p.payment_id}</p>
                  <p className="text-xs text-muted-foreground">
                    {p.paid_at ? dateFmt.format(new Date(p.paid_at)) : "Not paid yet"} · {plural(p.parcels, "parcel")}
                  </p>
                </div>
                <span className="font-semibold tabular-nums">{formatTaka(p.received)}</span>
              </Link>
            ))}
          </CardContent>
        </Card>
      </section>
    </>
  )
}

function DashboardSkeleton() {
  return (
    <div className="grid gap-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-32 rounded-xl" />
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} className="h-32 rounded-xl" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Skeleton className="h-64 rounded-xl" />
        <Skeleton className="h-64 rounded-xl" />
      </div>
    </div>
  )
}
