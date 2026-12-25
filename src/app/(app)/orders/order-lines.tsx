"use client"

import { SearchIcon, Trash2Icon, Undo2Icon } from "lucide-react"
import { useState } from "react"

import { ProductThumb } from "@/components/product-thumb"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { productName } from "@/lib/inventory"
import { formatTaka } from "@/lib/orders"
import { cn } from "@/lib/utils"

import type { SellProduct } from "./load-products"

export interface DraftLine {
  key: string
  /** Set for a line that is already in the order. */
  lineId?: number
  variantId: number | null
  productId?: string
  name: string
  image: string | null
  unitPrice: number
  quantity: string
  /** How many the order can have: what is in it now plus what is in stock. */
  max: number
}

export const lineQuantity = (l: DraftLine) => Math.max(0, Math.floor(Number(l.quantity) || 0))
export const linesTotal = (lines: DraftLine[]) => lines.reduce((t, l) => t + lineQuantity(l) * l.unitPrice, 0)
export const linesValid = (lines: DraftLine[]) =>
  lines.some((l) => lineQuantity(l) > 0) &&
  lines.every((l) => l.quantity !== "" && lineQuantity(l) <= l.max && (l.lineId !== undefined || lineQuantity(l) > 0))

/** The products of an order: search to add one, change how many, or take one out. */
export function OrderLines({
  products,
  lines,
  onChange,
}: {
  products: SellProduct[]
  lines: DraftLine[]
  onChange: (lines: DraftLine[]) => void
}) {
  const [search, setSearch] = useState("")
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const found = words.length
    ? products
        .filter((p) => words.every((w) => productName(p).toLowerCase().includes(w)))
        .sort((a, b) => Number(b.stock > 0) - Number(a.stock > 0))
        .slice(0, 8)
    : []

  const set = (key: string, quantity: string) => onChange(lines.map((l) => (l.key === key ? { ...l, quantity } : l)))
  /** How many more of a product can still be added. */
  function free(p: SellProduct) {
    const line = lines.find((l) => l.variantId === p.shopify_variant_id)
    return line ? line.max - lineQuantity(line) : p.stock
  }
  function add(p: SellProduct) {
    if (free(p) <= 0) return
    const line = lines.find((l) => l.variantId === p.shopify_variant_id)
    if (line) set(line.key, String(lineQuantity(line) + 1))
    else {
      onChange([
        ...lines,
        { key: p.id, productId: p.id, variantId: p.shopify_variant_id, name: productName(p), image: p.image_url, unitPrice: p.price, quantity: "1", max: p.stock },
      ])
    }
    setSearch("")
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3">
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
            {found.map((p) => {
              const left = free(p)
              return (
                <li key={p.id}>
                  <button
                    type="button"
                    disabled={left <= 0}
                    onClick={() => add(p)}
                    className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm hover:bg-muted disabled:opacity-50 disabled:hover:bg-transparent"
                  >
                    <ProductThumb url={p.image_url} className="size-8" />
                    <span className="min-w-0 flex-1 truncate">{productName(p)}</span>
                    <span className="shrink-0 text-right text-xs text-muted-foreground">
                      {formatTaka(p.price)}
                      <br />
                      {left > 0 ? `${left} in stock` : p.stock > 0 ? "No more in stock" : "Out of stock"}
                    </span>
                  </button>
                </li>
              )
            })}
            {!found.length && <li className="px-3 py-2 text-sm text-muted-foreground">No product found.</li>}
          </ul>
        )}
      </div>

      {lines.map((line) => {
        const quantity = lineQuantity(line)
        const removed = line.lineId !== undefined && quantity === 0
        return (
          <div key={line.key} className="grid gap-1 border-t pt-3">
            <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_5rem_6rem_auto]">
              <div className="col-span-3 flex min-w-0 items-center gap-3 sm:col-span-1">
                <ProductThumb url={line.image} />
                <div className={cn("min-w-0 text-sm", removed && "text-muted-foreground line-through")}>
                  <p className="font-medium">{line.name}</p>
                  <p className="text-muted-foreground">{formatTaka(line.unitPrice)} each</p>
                </div>
              </div>
              <Input
                type="number"
                inputMode="numeric"
                min={line.lineId === undefined ? 1 : 0}
                max={line.max}
                step={1}
                value={line.quantity}
                onChange={(e) => set(line.key, e.target.value)}
                aria-label={`Quantity of ${line.name}`}
                className="w-20"
              />
              <span className="text-right text-sm font-medium tabular-nums">{formatTaka(quantity * line.unitPrice)}</span>
              {removed ? (
                <Button type="button" variant="ghost" size="icon" aria-label={`Keep ${line.name}`} onClick={() => set(line.key, "1")}>
                  <Undo2Icon />
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove ${line.name}`}
                  onClick={() => (line.lineId === undefined ? onChange(lines.filter((l) => l.key !== line.key)) : set(line.key, "0"))}
                >
                  <Trash2Icon />
                </Button>
              )}
            </div>
            {quantity > line.max && <p className="text-xs text-destructive">At most {line.max}: there is no more in stock.</p>}
          </div>
        )
      })}
    </div>
  )
}
