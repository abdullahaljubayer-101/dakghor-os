"use client"

import { Loader2Icon, LockIcon, PencilIcon } from "lucide-react"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { OrderRow } from "@/lib/database.types"
import { codAmount, DELIVERY_OPTIONS, formatTaka, itemsSubtotal, pricingEditable } from "@/lib/orders"

import { updatePricingAction } from "../actions"

const ROUND_STEPS = [10, 50, 100]

/** Subtotal, delivery, discount, total and COD, with an editor for delivery and discount before the order is sent. */
export function OrderAmounts({ order }: { order: OrderRow }) {
  const subtotal = itemsSubtotal(order)
  const editable = pricingEditable(order)
  const savedDelivery = DELIVERY_OPTIONS.some((o) => o.title === order.shipping_title)
    ? order.shipping_title!
    : DELIVERY_OPTIONS[0].title

  const [editing, setEditing] = useState(false)
  const [delivery, setDelivery] = useState<string>(savedDelivery)
  const [discountText, setDiscountText] = useState(String(Number(order.discount)))
  const [pending, startTransition] = useTransition()

  const charge = editing
    ? DELIVERY_OPTIONS.find((o) => o.title === delivery)!.charge
    : Number(order.delivery_charge)
  const discount = editing ? Math.max(0, Math.floor(Number(discountText) || 0)) : Number(order.discount)
  const beforeDiscount = subtotal + charge
  const total = beforeDiscount - discount
  const cod = codAmount({ payment_status: order.payment_status, total_amount: total })
  const invalid = total < 0
  // e.g. Tk 770 -> Tk 770 / 750 / 700; leaves out repeats and the undiscounted total itself.
  const roundOptions = [...new Set(ROUND_STEPS.map((step) => Math.floor(beforeDiscount / step) * step))].filter(
    (n) => n > 0 && n < beforeDiscount,
  )

  function startEditing() {
    setDelivery(savedDelivery)
    setDiscountText(String(Number(order.discount)))
    setEditing(true)
  }

  /** Typing a new total sets the discount to whatever makes it up. */
  function setTotal(text: string) {
    const n = Math.floor(Number(text))
    if (text === "" || Number.isNaN(n)) return setDiscountText("0")
    setDiscountText(String(Math.max(0, beforeDiscount - n)))
  }

  function save() {
    startTransition(async () => {
      const result = await updatePricingAction({ id: order.id, delivery, discount })
      showResult(result)
      if (result.ok) setEditing(false)
    })
  }

  const deliveryLabel = editing ? delivery : order.shipping_title

  return (
    <div className="mt-1 grid gap-1.5 border-t pt-3">
      <Row label="Subtotal" value={formatTaka(subtotal)} />
      <Row
        label={deliveryLabel ? `Delivery (${deliveryLabel})` : "Delivery"}
        value={charge === 0 ? "Free" : formatTaka(charge)}
      />
      {(discount > 0 || editing) && <Row label="Discount" value={`− ${formatTaka(discount)}`} />}
      <Row label="Order total" value={formatTaka(total)} strong />
      <Row label="Cash to collect (COD)" value={formatTaka(cod)} muted />

      {editing ? (
        <div className="mt-3 grid gap-3 rounded-lg border bg-muted/30 p-3">
          <div className="grid gap-1.5">
            <Label>Delivery</Label>
            <Select
              items={DELIVERY_OPTIONS.map((o) => ({ value: o.title, label: `${o.title} · ${o.charge ? formatTaka(o.charge) : "Free"}` }))}
              value={delivery}
              onValueChange={(v) => v && setDelivery(v as string)}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DELIVERY_OPTIONS.map((o) => (
                  <SelectItem key={o.title} value={o.title}>
                    {o.title} · {o.charge ? formatTaka(o.charge) : "Free"}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="discount">Discount (Tk)</Label>
              <Input
                id="discount"
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={discountText}
                onChange={(e) => setDiscountText(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="new-total">New total (Tk)</Label>
              <Input
                id="new-total"
                type="number"
                inputMode="numeric"
                min={0}
                step={1}
                value={String(total)}
                onChange={(e) => setTotal(e.target.value)}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {roundOptions.length > 0 && <span className="text-xs text-muted-foreground">Round total down to</span>}
            {roundOptions.map((rounded) => (
              <Button
                key={rounded}
                type="button"
                variant="outline"
                size="sm"
                disabled={rounded === total}
                onClick={() => setDiscountText(String(beforeDiscount - rounded))}
              >
                {formatTaka(rounded)}
              </Button>
            ))}
            {discount > 0 && (
              <Button type="button" variant="ghost" size="sm" onClick={() => setDiscountText("0")}>
                No discount
              </Button>
            )}
          </div>

          {invalid && <p className="text-xs text-destructive">The discount can be at most {formatTaka(beforeDiscount)}.</p>}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setEditing(false)} disabled={pending}>
              Cancel
            </Button>
            <Button type="button" onClick={save} disabled={pending || invalid}>
              {pending && <Loader2Icon className="animate-spin" />}
              Save
            </Button>
          </div>
        </div>
      ) : editable ? (
        <Button type="button" variant="outline" size="sm" className="mt-2 w-fit" onClick={startEditing}>
          <PencilIcon />
          Edit delivery or discount
        </Button>
      ) : order.sent_to_steadfast_at ? (
        <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
          <LockIcon className="size-3" />
          Locked: this order is already booked in Steadfast.
        </p>
      ) : null}
    </div>
  )
}

function Row({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div
      className={
        strong ? "flex justify-between font-semibold" : muted ? "flex justify-between text-muted-foreground" : "flex justify-between"
      }
    >
      <span>{label}</span>
      <span>{value}</span>
    </div>
  )
}
