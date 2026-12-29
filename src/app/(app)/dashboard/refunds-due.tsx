"use client"

import { Loader2Icon } from "lucide-react"
import Link from "next/link"
import { useTransition } from "react"

import { showResult } from "@/components/action-result"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { OrderRow } from "@/lib/database.types"
import { formatTaka } from "@/lib/orders"

import { refundSentAction } from "../orders/actions"

type Due = Pick<OrderRow, "id" | "order_number" | "customer_name" | "phone" | "refund_due">

/** Cancelled or cheaper orders whose bKash money still has to be sent back by hand. */
export function RefundsDue({ orders }: { orders: Due[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Send back by bKash</CardTitle>
        <CardDescription>These customers paid, and then their order was cancelled, refunded or became cheaper.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {orders.map((o) => (
          <Refund key={o.id} order={o} />
        ))}
      </CardContent>
    </Card>
  )
}

function Refund({ order }: { order: Due }) {
  const [pending, start] = useTransition()
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <div className="min-w-0">
        <Link href={`/orders/${order.id}`} className="font-medium underline-offset-4 hover:underline">
          {order.order_number}
        </Link>{" "}
        <span className="text-muted-foreground">
          {order.customer_name} · <span className="font-mono text-[13px]">{order.phone}</span>
        </span>
      </div>
      <div className="flex items-center gap-3">
        <span className="font-semibold tabular-nums">{formatTaka(Number(order.refund_due))}</span>
        <Button
          size="sm"
          variant="outline"
          disabled={pending}
          onClick={() => start(async () => showResult(await refundSentAction(order.id)))}
        >
          {pending && <Loader2Icon className="animate-spin" />}
          I&apos;ve sent it
        </Button>
      </div>
    </div>
  )
}
