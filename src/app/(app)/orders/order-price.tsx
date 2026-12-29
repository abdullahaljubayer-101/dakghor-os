"use client"

import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { DELIVERY_OPTIONS, formatTaka, roundUpTo5 } from "@/lib/orders"

const ROUND_STEPS = [10, 50, 100]
const round2 = (n: number) => Math.round(n * 100) / 100
const optionLabel = (o: (typeof DELIVERY_OPTIONS)[number]) => `${o.title} · ${o.charge ? formatTaka(o.charge) : "Free"}`

export interface PriceDraft {
  delivery: string
  /** In Taka, as typed. */
  discount: string
}

/** What an order comes to. `codeOff` is what a discount code takes off the products, `deliveryOff` off the delivery. */
export function priceOf(products: number, codeOff: number, draft: PriceDraft, deliveryOff = 0) {
  const charge = DELIVERY_OPTIONS.find((o) => o.title === draft.delivery)!.charge
  const discount = Math.max(0, round2(Number(draft.discount) || 0))
  const before = round2(products - codeOff + charge - deliveryOff)
  return { charge, discount, before, total: round2(before - discount), max: round2(products - codeOff) }
}

export function OrderPrice({
  products,
  codeOff = 0,
  deliveryOff = 0,
  codeName,
  draft,
  onChange,
  bkashPaid = 0,
  wasDiscounted = false,
}: {
  products: number
  codeOff?: number
  deliveryOff?: number
  codeName?: string | null
  draft: PriceDraft
  onChange: (draft: PriceDraft) => void
  bkashPaid?: number
  wasDiscounted?: boolean
}) {
  const { charge, discount, before, total, max } = priceOf(products, codeOff, draft, deliveryOff)
  /** The total while it is being typed, so the box can also be empty or half filled in. */
  const [typed, setTyped] = useState<string | null>(null)
  const setDiscount = (n: number) => onChange({ ...draft, discount: n > 0 ? String(round2(n)) : "" })
  const roundOptions = [...new Set(ROUND_STEPS.map((step) => Math.floor(before / step) * step))].filter((n) => n > 0 && n < before && before - n <= max)
  const due = Math.max(0, total - bkashPaid)
  const cod = discount > 0 || codeOff > 0 || charge - deliveryOff === 0 || wasDiscounted ? roundUpTo5(due) : due

  return (
    <div className="grid gap-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="grid gap-1.5">
          <Label>Delivery</Label>
          <Select
            items={DELIVERY_OPTIONS.map((o) => ({ value: o.title, label: optionLabel(o) }))}
            value={draft.delivery}
            onValueChange={(v) => v && onChange({ ...draft, delivery: v as string })}
          >
            <SelectTrigger className="w-full" aria-label="Delivery">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DELIVERY_OPTIONS.map((o) => (
                <SelectItem key={o.title} value={o.title}>
                  {optionLabel(o)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="discount">Discount (Tk)</Label>
          <Input
            id="discount"
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            placeholder="0"
            value={draft.discount}
            onChange={(e) => onChange({ ...draft, discount: e.target.value })}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="new-total">Total (Tk)</Label>
          <Input
            id="new-total"
            type="number"
            inputMode="decimal"
            min={0}
            step="any"
            value={typed ?? String(total)}
            onChange={(e) => {
              setTyped(e.target.value)
              setDiscount(e.target.value === "" ? 0 : before - Number(e.target.value))
            }}
            onBlur={() => setTyped(null)}
          />
        </div>
      </div>
      {typed !== null && Number(typed) > before && (
        <p className="text-xs text-destructive">Without a discount the total is {formatTaka(before)}, so it can&apos;t be more than that.</p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {roundOptions.length > 0 && <span className="text-xs text-muted-foreground">Round total down to</span>}
        {roundOptions.map((n) => (
          <Button key={n} type="button" variant="outline" size="sm" disabled={n === total} onClick={() => setDiscount(before - n)}>
            {formatTaka(n)}
          </Button>
        ))}
        {discount > 0 && (
          <Button type="button" variant="ghost" size="sm" onClick={() => setDiscount(0)}>
            No discount
          </Button>
        )}
      </div>
      {discount > max && <p className="text-xs text-destructive">The discount can be at most {formatTaka(max)}, what the products cost.</p>}

      <dl className="grid gap-1.5 border-t pt-3 text-sm">
        <Row label="Products" value={formatTaka(products)} />
        {codeOff > 0 && <Row label={codeName ? `Code ${codeName}` : "Discount code"} value={`− ${formatTaka(round2(codeOff))}`} />}
        <Row label="Delivery" value={charge - deliveryOff > 0 ? formatTaka(charge - deliveryOff) : deliveryOff > 0 && codeName ? `Free with ${codeName}` : "Free"} />
        {discount > 0 && <Row label="Discount" value={`− ${formatTaka(discount)}`} />}
        <Row label="Order total" value={formatTaka(total)} strong />
        {bkashPaid > 0 && <Row label="Paid by bKash" value={`− ${formatTaka(bkashPaid)}`} />}
        <Row label="Rider collects (COD)" value={formatTaka(cod)} muted />
        {bkashPaid > total && <Row label="To send back by bKash" value={formatTaka(round2(bkashPaid - total))} strong />}
        {total === 0 && products > 0 && <p className="text-xs text-muted-foreground">Tk 0 orders count as PR, so the product cost goes to Marketing &amp; PR.</p>}
      </dl>
    </div>
  )
}

export function Row({ label, value, strong, muted }: { label: string; value: string; strong?: boolean; muted?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? "font-semibold" : muted ? "text-muted-foreground" : ""}`}>
      <dt>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  )
}
