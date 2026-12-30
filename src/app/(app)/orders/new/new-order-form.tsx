"use client"

import { Loader2Icon } from "lucide-react"
import { useRouter } from "next/navigation"
import { Suspense, useEffect, useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Skeleton } from "@/components/ui/skeleton"
import type { AbandonedCheckout } from "@/lib/integrations/shopify-checkouts"
import { productName } from "@/lib/inventory"
import { DELIVERY_OPTIONS, formatTaka, normalizeBdPhone, usualDelivery } from "@/lib/orders"

import { CodeSelect } from "../code-select"
import { CustomerFields } from "../customer-fields"
import { createOrderAction, findCustomerAction, priceCodeAction, type CodePrice, type CustomerInput, type KnownCustomer } from "../edit-actions"
import type { LoadedCodes } from "../load-codes"
import type { SellProduct } from "../load-products"
import { lineQuantity, linesTotal, linesValid, OrderLines, type DraftLine } from "../order-lines"
import { OrderPrice, priceOf, type PriceDraft } from "../order-price"

const SOURCES = [
  { value: "chat", label: "Chat" },
  { value: "phone", label: "Phone call" },
] as const

/** How long the products must stay the same before Shopify is asked what the code takes off. */
const CODE_DEBOUNCE_MS = 400

interface Props {
  products: SellProduct[]
  codes: Promise<LoadedCodes>
  /** The abandoned cart this order is made from. */
  cart?: (AbandonedCheckout & { code: string | null }) | null
}

/**
 * Next.js keeps a page you leave as it was, typed text too. A new key after each order gives a blank form for the
 * next one, while an order that isn't made yet is still there when you come back to it.
 */
export function NewOrderForm(props: Props) {
  const [round, setRound] = useState(0)
  // The cart only fills the first form: the next order is a new customer.
  return <OrderForm key={round} {...props} cart={round ? null : props.cart} onDone={() => setRound((n) => n + 1)} />
}

function OrderForm({ products, codes, cart, onDone }: Props & { onDone: () => void }) {
  const router = useRouter()
  const [source, setSource] = useState<"chat" | "phone">(cart ? "phone" : "chat")
  const [customer, setCustomer] = useState<CustomerInput>({
    name: cart?.name ?? "",
    phone: cart?.phone ?? "",
    email: cart?.email ?? "",
    address: cart?.address ?? "",
    city: cart?.city ?? "",
    note: "",
  })
  const [lines, setLines] = useState<DraftLine[]>(() => cartLines(cart, products))
  const [price, setPrice] = useState<PriceDraft>({ delivery: cart ? cartDelivery(cart) : "Inside Dhaka", discount: "" })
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

  // What the discount code takes off. Shopify works it out again whenever the products or the delivery change.
  const [code, setCode] = useState(cart?.code ?? null)
  const [attempt, setAttempt] = useState(0)
  const [priced, setPriced] = useState<{ key: string; result: CodePrice } | null>(null)
  const added = lines.filter((l) => lineQuantity(l) > 0).map((l) => ({ productId: l.productId!, quantity: lineQuantity(l) }))
  const codeKey = code && added.length ? JSON.stringify({ code, added, delivery: price.delivery, attempt }) : null
  useEffect(() => {
    if (!codeKey) return
    let current = true
    const timer = setTimeout(async () => {
      const { code, added, delivery } = JSON.parse(codeKey)
      const result = await priceCodeAction({ code, added, delivery }).catch(
        (): CodePrice => ({ ok: false, message: "The discount could not be worked out. Pick the code again to retry." }),
      )
      if (current) setPriced({ key: codeKey, result })
    }, CODE_DEBOUNCE_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [codeKey])
  const pricing = codeKey !== null && priced?.key !== codeKey
  const codeResult = codeKey !== null && !pricing ? priced!.result : null
  const off = codeResult?.ok ? codeResult : { itemsOff: 0, deliveryOff: 0 }

  const gross = linesTotal(lines)
  const { total, max, discount } = priceOf(gross, off.itemsOff, price, off.deliveryOff)
  const paid = Math.max(0, Number(bkash) || 0)
  const valid = linesValid(lines) && !pricing && codeResult?.ok !== false && total >= 0 && discount <= max && paid <= total

  const missing = cart ? cart.items.filter((i) => !cartProduct(i, products)).map((i) => i.name) : []

  function save(event: React.FormEvent) {
    event.preventDefault()
    start(async () => {
      const result = await createOrderAction({
        source,
        customer,
        added,
        code,
        delivery: price.delivery,
        discount,
        expectedTotal: total,
        bkashPaid: paid,
      })
      showResult(result)
      if (result.id) {
        router.push(`/orders/${result.id}`)
        onDone()
      } else setAttempt((n) => n + 1) // the code or a price may have changed: ask Shopify again
    })
  }

  return (
    <form onSubmit={save} className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {cart && (
        <p className="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
          Filled in from the abandoned cart. Check it with the customer first, the delivery too.
          {missing.length > 0 && ` Not added, because it isn't for sale or in stock any more: ${missing.join(", ")}.`}
        </p>
      )}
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
          <div className="grid gap-1.5">
            <Label>Discount code</Label>
            <Suspense fallback={<Skeleton className="h-8 w-full rounded-lg" />}>
              <CodeSelect loaded={codes} value={code} onChange={(c) => (setCode(c), setAttempt((n) => n + 1))} />
            </Suspense>
            {code && !codeKey && <p className="text-xs text-muted-foreground">Add a product, and {code} takes its discount off by itself.</p>}
            {pricing && (
              <p role="status" className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Loader2Icon className="size-3 animate-spin" />
                Working out {code}...
              </p>
            )}
            {codeResult?.ok && (
              <p role="status" className="text-xs text-money-in">
                {code} takes off {formatTaka(codeResult.itemsOff + codeResult.deliveryOff)}
                {codeResult.deliveryOff > 0 && ", the delivery charge"}.
              </p>
            )}
            {codeResult?.ok === false && (
              <p role="alert" className="text-xs text-destructive">
                {codeResult.message} Pick another code, or No code.
              </p>
            )}
          </div>
          <OrderPrice
            products={gross}
            codeOff={off.itemsOff}
            deliveryOff={off.deliveryOff}
            codeName={code}
            draft={price}
            onChange={setPrice}
            bkashPaid={paid}
          />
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

const cartProduct = (item: AbandonedCheckout["items"][number], products: SellProduct[]) =>
  products.find((p) => p.shopify_variant_id === item.variantId && p.stock > 0)

/** The cart's products that can still be sold, at today's price and at most what is in stock. */
function cartLines(cart: Props["cart"], products: SellProduct[]): DraftLine[] {
  const lines = new Map<string, DraftLine>()
  for (const item of cart?.items ?? []) {
    const p = cartProduct(item, products)
    if (!p) continue
    const quantity = String(Math.min(item.quantity + Number(lines.get(p.id)?.quantity ?? 0), p.stock))
    lines.set(p.id, { key: p.id, productId: p.id, variantId: p.shopify_variant_id, name: productName(p), image: p.image_url, unitPrice: p.price, quantity, max: p.stock })
  }
  return [...lines.values()]
}

function cartDelivery(cart: AbandonedCheckout) {
  const charge = usualDelivery({ delivery_charge: 0, usual_delivery: null, address: cart.address, city: cart.city })
  return (DELIVERY_OPTIONS.find((o) => o.charge === charge) ?? DELIVERY_OPTIONS[0]).title
}
