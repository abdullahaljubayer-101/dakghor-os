"use client"

import { Loader2Icon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useEffect, useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { formatTaka, normalizeBdPhone } from "@/lib/orders"

import { CustomerFields } from "../customer-fields"
import { createOrderAction, findCustomerAction, type CustomerInput, type KnownCustomer } from "../edit-actions"
import type { SellProduct } from "../load-products"
import { lineQuantity, linesTotal, linesValid, OrderLines, type DraftLine } from "../order-lines"
import { OrderPrice, priceOf, type PriceDraft } from "../order-price"

const SOURCES = [
  { value: "chat", label: "Chat" },
  { value: "phone", label: "Phone call" },
] as const

export function NewOrderForm({ products }: { products: SellProduct[] }) {
  const router = useRouter()
  const [source, setSource] = useState<"chat" | "phone">("chat")
  const [customer, setCustomer] = useState<CustomerInput>({ name: "", phone: "", email: "", address: "", city: "", note: "" })
  const [lines, setLines] = useState<DraftLine[]>([])
  const [price, setPrice] = useState<PriceDraft>({ delivery: "Inside Dhaka", discount: "" })
  const [bkash, setBkash] = useState("")
  const [pending, start] = useTransition()

  // A returning customer: look them up as soon as the number is complete.
  const phone = normalizeBdPhone(customer.phone)
  const [known, setKnown] = useState<{ phone: string; customer: KnownCustomer | null } | null>(null)
  useEffect(() => {
    if (!phone) return
    let current = true
    findCustomerAction(phone).then(
      (found) => current && setKnown({ phone, customer: found }),
      () => {},
    )
    return () => {
      current = false
    }
  }, [phone])
  const earlier = known && known.phone === phone ? known.customer : null

  const gross = linesTotal(lines)
  const { total, max, discount } = priceOf(gross, 0, price)
  const paid = Math.max(0, Number(bkash) || 0)
  const valid = linesValid(lines) && total >= 0 && discount <= max && paid <= total

  function save(event: React.FormEvent) {
    event.preventDefault()
    start(async () => {
      const result = await createOrderAction({
        source,
        customer,
        added: lines.map((l) => ({ productId: l.productId!, quantity: lineQuantity(l) })),
        delivery: price.delivery,
        discount,
        expectedTotal: total,
        bkashPaid: paid,
      })
      showResult(result)
      if (result.id) router.push(`/orders/${result.id}`)
    })
  }

  return (
    <form onSubmit={save} className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Customer</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div role="radiogroup" aria-label="Where the order came from" className="flex gap-2">
            {SOURCES.map((s) => (
              <Button
                key={s.value}
                type="button"
                role="radio"
                aria-checked={source === s.value}
                variant={source === s.value ? "default" : "outline"}
                size="sm"
                onClick={() => setSource(s.value)}
              >
                {s.label}
              </Button>
            ))}
          </div>
          <CustomerFields value={customer} onChange={setCustomer} />
          {earlier && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2 text-sm">
              <span>
                {earlier.name} ordered {earlier.orders} time{earlier.orders === 1 ? "" : "s"} before
                {earlier.cancelled > 0 && `, ${earlier.cancelled} cancelled`}. Last: {earlier.orderNumber}.
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() =>
                  setCustomer({ ...customer, name: earlier.name, email: earlier.email, address: earlier.address, city: earlier.city })
                }
              >
                Fill in details
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Products</CardTitle>
        </CardHeader>
        <CardContent>
          <OrderLines products={products} lines={lines} onChange={setLines} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Delivery and price</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4">
          <OrderPrice products={gross} draft={price} onChange={setPrice} bkashPaid={paid} />
          <div className="grid gap-1.5 border-t pt-4">
            <Label htmlFor="bkash">Already paid by bKash (Tk)</Label>
            <div className="flex flex-wrap items-center gap-2">
              <Input id="bkash" type="number" inputMode="decimal" min={0} step="0.01" placeholder="0" value={bkash} onChange={(e) => setBkash(e.target.value)} className="w-32" />
              {total > 0 && (
                <Button type="button" variant="outline" size="sm" onClick={() => setBkash(String(total))}>
                  All of it
                </Button>
              )}
            </div>
            {paid > total && <p className="text-xs text-destructive">That is more than the total of {formatTaka(total)}.</p>}
          </div>
        </CardContent>
      </Card>
      <div className="flex justify-end">
        <Button type="submit" disabled={pending || !valid}>
          {pending && <Loader2Icon className="animate-spin" />}
          Create order
        </Button>
      </div>
    </form>
  )
}
