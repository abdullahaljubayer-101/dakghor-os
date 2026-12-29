"use client"

import { Loader2Icon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import type { OrderRow } from "@/lib/database.types"
import { formatTaka } from "@/lib/orders"

import { deletedOrderAction } from "../orders/actions"

type Deleted = Pick<OrderRow, "id" | "order_number" | "customer_name" | "total_amount">

/** Orders that are gone in Shopify but have money or a parcel here, so they don't disappear by themselves. */
export function DeletedInShopify({ orders }: { orders: Deleted[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Deleted in Shopify</CardTitle>
        <CardDescription>
          {orders.length === 1 ? "This order has" : "These orders have"} money or a parcel in DakghorOS. Delete here too, or keep?
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {orders.map((o) => (
          <DeletedOrder key={o.id} order={o} />
        ))}
      </CardContent>
    </Card>
  )
}

function DeletedOrder({ order }: { order: Deleted }) {
  const [open, setOpen] = useState(false)
  const [pending, start] = useTransition()
  const router = useRouter()
  const choose = (choice: "delete" | "keep") =>
    start(async () => {
      const result = await deletedOrderAction(order.id, choice)
      showResult(result)
      if (!result.ok) return
      setOpen(false)
      if (choice === "delete") router.replace("/dashboard")
    })
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
      <div className="min-w-0">
        <Link href={`/orders/${order.id}`} className="font-medium underline-offset-4 hover:underline">
          {order.order_number}
        </Link>{" "}
        <span className="text-muted-foreground">
          {order.customer_name} · {formatTaka(Number(order.total_amount))}
        </span>
      </div>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={pending} onClick={() => choose("keep")}>
          {pending && !open && <Loader2Icon className="animate-spin" />}
          Keep
        </Button>
        <Button size="sm" variant="destructive" disabled={pending} onClick={() => setOpen(true)}>
          Delete
        </Button>
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete {order.order_number}?</DialogTitle>
            <DialogDescription>
              This can&apos;t be undone. Its sale and profit leave your reports. Money already written in the cash book stays.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" disabled={pending} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button variant="destructive" disabled={pending} onClick={() => choose("delete")}>
              {pending && <Loader2Icon className="animate-spin" />}
              Delete order
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
