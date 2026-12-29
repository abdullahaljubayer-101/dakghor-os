"use client"

import { Loader2Icon } from "lucide-react"
import Link from "next/link"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import type { OrderRow } from "@/lib/database.types"
import { formatTaka } from "@/lib/orders"

import { refundedOrderAction, updateStatusesAction } from "../orders/actions"

type Refunded = Pick<
  OrderRow,
  "id" | "order_number" | "customer_name" | "bkash_paid" | "refund_asked" | "steadfast_consignment_id"
>

/** Orders that were refunded in Shopify but not cancelled, so it isn't clear what happens to the parcel. */
export function RefundedInShopify({ orders }: { orders: Refunded[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Refunded in Shopify, not cancelled</CardTitle>
        <CardDescription>Cancel the order, or let the rider collect the refunded money?</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-4">
        {orders.map((o) => (
          <RefundedOrder key={o.id} order={o} />
        ))}
      </CardContent>
    </Card>
  )
}

function RefundedOrder({ order }: { order: Refunded }) {
  const [chosen, setChosen] = useState<"cancel" | "cod" | "leave" | null>(null)
  const [pending, start] = useTransition()
  const refunded = Number(order.refund_asked)
  const partly = refunded < Number(order.bkash_paid)
  const choose = (choice: "cancel" | "cod" | "leave") => {
    setChosen(choice)
    start(async () =>
      showResult(
        choice === "cancel"
          ? await updateStatusesAction({ ids: [order.id], paymentStatus: "refunded", orderStatus: "cancelled" })
          : await refundedOrderAction(order.id, choice),
      ),
    )
  }
  const spinner = (choice: typeof chosen) => pending && chosen === choice && <Loader2Icon className="animate-spin" />
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <div className="min-w-0">
        <Link href={`/orders/${order.id}`} className="font-medium underline-offset-4 hover:underline">
          {order.order_number}
        </Link>{" "}
        <span className="text-muted-foreground">
          {order.customer_name} · {formatTaka(refunded)} refunded{partly && ` of ${formatTaka(Number(order.bkash_paid))}`}
        </span>
        {order.steadfast_consignment_id && (
          <p className="text-xs text-muted-foreground">Already booked: if you cancel, cancel the parcel in Steadfast too.</p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {partly && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => choose("leave")}>
            {spinner("leave")}
            Collect nothing
          </Button>
        )}
        <Button size="sm" variant="outline" disabled={pending} onClick={() => choose("cod")}>
          {spinner("cod")}
          Collect {formatTaka(refunded)} as COD
        </Button>
        <Button size="sm" variant="destructive" disabled={pending} onClick={() => choose("cancel")}>
          {spinner("cancel")}
          Cancel order
        </Button>
      </div>
    </div>
  )
}
