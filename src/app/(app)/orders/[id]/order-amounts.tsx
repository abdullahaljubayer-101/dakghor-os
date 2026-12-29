"use client"

import { Loader2Icon } from "lucide-react"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { OrderRow } from "@/lib/database.types"
import { courierCodAmount, formatTaka, itemsSubtotal, orderItems } from "@/lib/orders"

import { addBkashPaymentAction } from "../edit-actions"
import { Row } from "../order-price"

/** What the order comes to, what is paid, and what the rider collects. */
export function OrderAmounts({ order }: { order: OrderRow }) {
  const products = orderItems(order).reduce((t, i) => t + i.quantity * i.unitPrice, 0)
  const codeOff = Math.round((products - itemsSubtotal(order)) * 100) / 100
  const delivery = Number(order.delivery_charge)
  const paid = Number(order.bkash_paid)
  const kept = Number(order.bkash_kept)
  const cancelled = order.order_status === "cancelled" && ["refunded", "delivery_paid"].includes(order.payment_status)
  const due = Math.round((Number(order.total_amount) - paid) * 100) / 100
  const canPay = order.payment_status === "unpaid" && order.order_status !== "cancelled" && order.shopify_order_id !== null && due > 0

  return (
    <div className="mt-1 grid gap-3 border-t pt-3">
      <dl className="grid gap-1.5">
        <Row label="Products" value={formatTaka(products)} />
        {codeOff > 0 && <Row label="Discount code" value={`− ${formatTaka(codeOff)}`} />}
        <Row label={order.shipping_title ? `Delivery (${order.shipping_title})` : "Delivery"} value={delivery ? formatTaka(delivery) : "Free"} />
        {Number(order.discount) > 0 && <Row label="Discount" value={`− ${formatTaka(Number(order.discount))}`} />}
        <Row label="Order total" value={formatTaka(Number(order.total_amount))} strong />
        {paid > 0 && <Row label="Paid by bKash" value={formatTaka(paid)} />}
        {kept > 0 && <Row label="Kept for the delivery" value={formatTaka(kept)} />}
        {cancelled && paid > kept && <Row label="Sent back by bKash" value={formatTaka(paid - kept)} />}
        {Number(order.refunded) > 0 && <Row label="Refunded" value={`− ${formatTaka(Number(order.refunded))}`} />}
        <Row label="Rider collects (COD)" value={formatTaka(courierCodAmount(order))} muted />
      </dl>
      {canPay && <BkashPayment key={order.updated_at} orderId={order.id} due={due} />}
    </div>
  )
}

/** Part or all of the money came in by bKash: the rider collects the rest. */
function BkashPayment({ orderId, due }: { orderId: string; due: number }) {
  const [open, setOpen] = useState(false)
  const [amount, setAmount] = useState("")
  const [pending, start] = useTransition()
  if (!open) {
    return (
      <Button type="button" variant="outline" size="sm" className="w-fit" onClick={() => setOpen(true)}>
        Add bKash payment
      </Button>
    )
  }
  return (
    <form
      className="grid gap-2 rounded-lg border bg-muted/30 p-3"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => showResult(await addBkashPaymentAction(orderId, Number(amount))))
      }}
    >
      <label htmlFor="bkash-amount" className="text-sm font-medium">
        Amount received by bKash (Tk)
      </label>
      <div className="flex flex-wrap gap-2">
        <Input
          id="bkash-amount"
          type="number"
          inputMode="decimal"
          min={0.01}
          max={due}
          step="0.01"
          required
          autoFocus
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          className="w-32"
        />
        <Button type="submit" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          Save
        </Button>
        <Button type="button" variant="ghost" disabled={pending} onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{formatTaka(due)} is still to be paid. Check the bKash app first.</p>
    </form>
  )
}
