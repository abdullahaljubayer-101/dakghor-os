"use client"

import { Loader2Icon, SearchIcon, Trash2Icon } from "lucide-react"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { ProductThumb } from "@/components/product-thumb"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { todayDhaka } from "@/lib/finance"
import { productName } from "@/lib/inventory"
import { formatTaka } from "@/lib/orders"

import { savePurchaseAction } from "../actions"
import type { PickProduct } from "./load-products"

interface Line {
  productId: string
  quantity: string
  unitCost: string
}

export interface PurchaseDraft {
  id: string
  supplier: string
  date: string
  extraCost: number
  note: string
  items: { productId: string; quantity: number; unitCost: number }[]
}

interface Props {
  products: PickProduct[]
  suppliers: string[]
  purchase?: PurchaseDraft
  onDone?: () => void
}

/** Next.js keeps a page you leave as it was, so a new key after saving gives a blank form for the next purchase. */
export function PurchaseForm(props: Props) {
  const [round, setRound] = useState(0)
  return <PurchaseFields key={round} {...props} onSaved={() => setRound((n) => n + 1)} />
}

function PurchaseFields({ products, suppliers, purchase, onDone, onSaved }: Props & { onSaved: () => void }) {
  const router = useRouter()
  const [supplier, setSupplier] = useState(purchase?.supplier ?? "")
  const [date, setDate] = useState(purchase?.date ?? todayDhaka())
  const [extra, setExtra] = useState(purchase?.extraCost ? String(purchase.extraCost) : "")
  const [note, setNote] = useState(purchase?.note ?? "")
  const [lines, setLines] = useState<Line[]>(
    purchase?.items.map((i) => ({ productId: i.productId, quantity: String(i.quantity), unitCost: String(i.unitCost) })) ?? [],
  )
  const [search, setSearch] = useState("")
  const [pending, start] = useTransition()

  const byId = new Map(products.map((p) => [p.id, p]))
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const found = words.length
    ? products
        .filter((p) => !lines.some((l) => l.productId === p.id) && words.every((w) => productName(p).toLowerCase().includes(w)))
        .slice(0, 8)
    : []
  const subtotal = lines.reduce((t, l) => t + (Number(l.quantity) || 0) * (Number(l.unitCost) || 0), 0)
  const total = subtotal + (Number(extra) || 0)

  const set = (i: number, change: Partial<Line>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...change } : l)))
  function add(p: PickProduct) {
    setLines([...lines, { productId: p.id, quantity: "1", unitCost: p.cost === null ? "" : String(p.cost) }])
    setSearch("")
  }

  function save(event: React.FormEvent) {
    event.preventDefault()
    start(async () => {
      const result = await savePurchaseAction({
        id: purchase?.id ?? null,
        supplier,
        date,
        extraCost: extra.trim() === "" ? 0 : Number(extra),
        note,
        items: lines.map((l) => ({
          productId: l.productId,
          quantity: l.quantity.trim() === "" ? NaN : Number(l.quantity),
          unitCost: l.unitCost.trim() === "" ? NaN : Number(l.unitCost),
        })),
      })
      showResult(result)
      if (!result.ok) return
      if (onDone) return onDone()
      router.push(`/inventory/purchases/${result.id}`)
      onSaved()
    })
  }

  return (
    <form onSubmit={save} className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Purchase</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <div className="grid gap-1.5">
            <Label htmlFor="supplier">Supplier</Label>
            <Input id="supplier" list="suppliers" required maxLength={80} value={supplier} onChange={(e) => setSupplier(e.target.value)} placeholder="Pick one or type a new name" />
            <datalist id="suppliers">
              {suppliers.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="purchase-date">Date</Label>
            <Input id="purchase-date" type="date" required max={todayDhaka()} value={date} onChange={(e) => setDate(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="extra">Shipping and other costs (Tk)</Label>
            <Input id="extra" type="number" inputMode="decimal" min={0} step="0.01" value={extra} onChange={(e) => setExtra(e.target.value)} />
            <p className="text-xs text-muted-foreground">Shared over the products by their cost, so each product&apos;s cost is the real one.</p>
          </div>
          <div className="grid content-start gap-1.5">
            <Label htmlFor="purchase-note">Note (optional)</Label>
            <Input id="purchase-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Products</CardTitle>
        </CardHeader>
        <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <div className="grid gap-1">
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== "Enter") return
                  e.preventDefault()
                  if (found.length) add(found[0])
                }}
                placeholder="Search a product to add"
                aria-label="Search a product to add"
                className="pl-8"
              />
            </div>
            {words.length > 0 && (
              <ul className="divide-y overflow-hidden rounded-lg border">
                {found.map((p) => (
                  <li key={p.id}>
                    <button type="button" onClick={() => add(p)} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted">
                      <ProductThumb url={p.image_url} className="size-8" />
                      <span className="min-w-0 flex-1 truncate">{productName(p)}</span>
                      <span className="shrink-0 text-xs text-muted-foreground">{p.stock} in stock</span>
                    </button>
                  </li>
                ))}
                {!found.length && <li className="px-3 py-2 text-sm text-muted-foreground">No product found. Add a new product first, then buy it here.</li>}
              </ul>
            )}
          </div>

          {lines.map((line, i) => {
            const p = byId.get(line.productId)
            return (
              <div key={line.productId} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2 border-t pt-3 sm:grid-cols-[minmax(0,1fr)_6rem_8rem_auto]">
                <div className="col-span-3 flex min-w-0 items-center gap-3 self-center sm:col-span-1">
                  <ProductThumb url={p?.image_url ?? null} />
                  <span className="min-w-0 text-sm font-medium">{p ? productName(p) : "Deleted product"}</span>
                </div>
                <label className="grid gap-1 text-xs text-muted-foreground">
                  Quantity
                  <Input type="number" inputMode="numeric" min={1} step={1} required value={line.quantity} onChange={(e) => set(i, { quantity: e.target.value })} />
                </label>
                <label className="grid gap-1 text-xs text-muted-foreground">
                  Cost each (Tk)
                  <Input type="number" inputMode="decimal" min={0} step="0.01" required value={line.unitCost} onChange={(e) => set(i, { unitCost: e.target.value })} />
                </label>
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${p ? productName(p) : "product"}`} onClick={() => setLines(lines.filter((_, j) => j !== i))}>
                  <Trash2Icon />
                </Button>
              </div>
            )
          })}

          <div className="flex items-baseline justify-between border-t pt-3">
            <span className="text-sm text-muted-foreground">Total</span>
            <span className="text-lg font-semibold tabular-nums">{formatTaka(total)}</span>
          </div>
        </CardContent>
      </Card>

      <div className="flex justify-end gap-2">
        {onDone && (
          <Button type="button" variant="outline" onClick={onDone} disabled={pending}>
            Cancel
          </Button>
        )}
        <Button type="submit" disabled={pending || !lines.length}>
          {pending && <Loader2Icon className="animate-spin" />}
          {purchase ? "Save" : "Add purchase"}
        </Button>
      </div>
    </form>
  )
}
