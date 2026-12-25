"use client"

import { Loader2Icon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { EditableOrder } from "@/lib/integrations/shopify-orders"
import { cn } from "@/lib/utils"

import { editOrderAction } from "../../edit-actions"
import type { SellProduct } from "../../load-products"
import { lineQuantity, linesTotal, linesValid, OrderLines, type DraftLine } from "../../order-lines"
import { OrderPrice, priceOf, type PriceDraft } from "../../order-price"

export function EditForm({
  orderId,
  live,
  products,
  delivery,
  discount,
  bkashPaid,
  booked,
  hasEmail,
}: {
  orderId: string
  live: EditableOrder
  products: SellProduct[]
  delivery: string
  discount: number
  bkashPaid: number
  booked: boolean
  hasEmail: boolean
}) {
  const router = useRouter()
  const [lines, setLines] = useState<DraftLine[]>(() =>
    live.lines.map((l) => {
      const product = products.find((p) => p.shopify_variant_id === l.variantId)
      return {
        key: String(l.id),
        lineId: l.id,
        variantId: l.variantId,
        name: l.name,
        image: product?.image_url ?? null,
        unitPrice: l.unitPrice,
        quantity: String(l.quantity),
        max: l.quantity + Math.max(0, product?.stock ?? 0),
      }
    }),
  )
  const [price, setPrice] = useState<PriceDraft>({ delivery, discount: discount ? String(discount) : "" })
  /** Shopify's own total, when it differs from the one worked out here. */
  const [accepted, setAccepted] = useState<number | null>(null)
  const [pending, start] = useTransition()

  const gross = linesTotal(lines)
  const codeOff = Math.min(gross, (gross * live.codePercent) / 100 + live.codeAmount)
  const { total, max, discount: off } = priceOf(gross, codeOff, price)
  const valid = linesValid(lines) && total >= 0 && off <= max

  function save(event: React.FormEvent) {
    event.preventDefault()
    start(async () => {
      const result = await editOrderAction({
        id: orderId,
        lines: lines.flatMap((l) => (l.lineId === undefined ? [] : [{ lineId: l.lineId, quantity: lineQuantity(l) }])),
        added: lines.flatMap((l) => (l.productId ? [{ productId: l.productId, quantity: lineQuantity(l) }] : [])),
        delivery: price.delivery,
        discount: off,
        expectedTotal: accepted ?? total,
      })
      showResult(result)
      if (result.ok) router.push(`/orders/${orderId}`)
      else setAccepted(result.total ?? null)
    })
  }

  return (
    <form onSubmit={save} className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Products</CardTitle>
        </CardHeader>
        <CardContent>
          <OrderLines products={products} lines={lines} onChange={(l) => (setLines(l), setAccepted(null))} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Delivery and price</CardTitle>
        </CardHeader>
        <CardContent>
          <OrderPrice
            products={gross}
            codeOff={codeOff}
            codeName={live.codeName}
            draft={price}
            onChange={(p) => (setPrice(p), setAccepted(null))}
            bkashPaid={bkashPaid}
          />
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">
        {!hasEmail
          ? "This customer has no email address, so nobody is told."
          : total > bkashPaid
            ? "The customer gets one email with the new order."
            : total < bkashPaid
              ? "The customer gets Shopify's refund email."
              : "Shopify sends no email for this change, because nothing is left to pay."}
        {booked && " The parcel is already booked, so change its COD in Steadfast too."}
      </p>
      <div className="flex justify-end gap-2">
        <Link href={`/orders/${orderId}`} className={cn(buttonVariants({ variant: "outline" }))}>
          Cancel
        </Link>
        <Button type="submit" disabled={pending || !valid}>
          {pending && <Loader2Icon className="animate-spin" />}
          Save changes
        </Button>
      </div>
    </form>
  )
}
