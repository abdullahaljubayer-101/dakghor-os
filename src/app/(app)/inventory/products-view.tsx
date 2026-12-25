"use client"

import { ArchiveIcon, ArchiveRestoreIcon, Loader2Icon, RefreshCwIcon, SearchIcon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { ProductThumb } from "@/components/product-thumb"
import { Button, buttonVariants } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { ProductListRow } from "@/lib/database.types"
import { productName } from "@/lib/inventory"
import { formatTaka } from "@/lib/orders"
import { cn } from "@/lib/utils"

import { setProductsStatusAction, syncProductsAction } from "./actions"
import { StockBadge } from "./stock-badge"

export function SyncProductsButton() {
  const [pending, start] = useTransition()
  return (
    <Button variant="outline" disabled={pending} onClick={() => start(async () => showResult(await syncProductsAction()))}>
      {pending ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
      Sync with Shopify
    </Button>
  )
}

const SHOW = [
  { value: "active", label: "All active" },
  { value: "low", label: "Low stock" },
  { value: "out", label: "Sold out" },
  { value: "no-cost", label: "No cost" },
  { value: "draft", label: "Draft" },
  { value: "archived", label: "Archived" },
]
const SORT = [
  { value: "newest", label: "Newest first" },
  { value: "name", label: "Name" },
  { value: "stock", label: "Least stock" },
  { value: "value", label: "Most stock value" },
  { value: "sold", label: "Best selling" },
]
const ALL_TYPES = "all"

interface Filters {
  q: string
  show: string
  type: string
  sort: string
}

export function ProductsView({
  products,
  total,
  page,
  pageSize,
  filters,
  types,
  noCost,
}: {
  products: ProductListRow[]
  total: number
  page: number
  pageSize: number
  filters: Filters
  types: string[]
  noCost: number
}) {
  const router = useRouter()
  const [q, setQ] = useState(filters.q)
  const [selected, setSelected] = useState<string[]>([])
  const [loading, startLoading] = useTransition()
  const [saving, startSaving] = useTransition()

  const href = (change: Partial<Filters & { page: string }>) => {
    const all = { ...filters, ...change }
    const params = new URLSearchParams(Object.entries(all).filter(([, v]) => v))
    return `/inventory?${params}`
  }
  const go = (change: Partial<Filters>) => startLoading(() => router.push(href(change), { scroll: false }))
  const archived = filters.show === "archived"
  const everyone = products.length > 0 && selected.length === products.length

  function setStatus() {
    startSaving(async () => {
      const result = await setProductsStatusAction(selected, archived ? "active" : "archived")
      showResult(result)
      if (result.ok) setSelected([])
    })
  }

  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-3" aria-busy={loading}>
      <div className="flex flex-wrap items-center gap-2">
        <form
          className="relative min-w-48 flex-1"
          onSubmit={(e) => {
            e.preventDefault()
            go({ q: q.trim() })
          }}
        >
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" aria-label="Search products" className="pl-8" />
        </form>
        <Pick label="Show" items={SHOW} value={filters.show} onChange={(show) => go({ show })} />
        <Pick
          label="Type"
          items={[{ value: ALL_TYPES, label: "All types" }, ...types.map((t) => ({ value: t, label: t }))]}
          value={filters.type || ALL_TYPES}
          onChange={(type) => go({ type: type === ALL_TYPES ? "" : type })}
        />
        <Pick label="Sort" items={SORT} value={filters.sort} onChange={(sort) => go({ sort })} />
        {loading && <Loader2Icon className="size-4 animate-spin text-muted-foreground" />}
      </div>

      {noCost > 0 && filters.show !== "no-cost" && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {noCost} active product{noCost === 1 ? " has" : "s have"} no cost, so profit can&apos;t be worked out for {noCost === 1 ? "it" : "them"}.{" "}
          <Link href="/inventory?show=no-cost" className="underline underline-offset-4">
            Show
          </Link>
        </p>
      )}

      <div className="overflow-hidden rounded-xl border bg-background">
        <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-sm">
          <h2 className="text-base font-semibold">
            {selected.length ? `${selected.length} selected` : `${total} product${total === 1 ? "" : "s"}`}
          </h2>
          {selected.length > 0 && (
            <Button size="sm" variant="outline" onClick={setStatus} disabled={saving}>
              {saving ? <Loader2Icon className="animate-spin" /> : archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
              {archived ? "Bring back" : "Archive"}
            </Button>
          )}
        </div>
        {products.length === 0 ? (
          <p className="px-6 py-14 text-center text-sm text-muted-foreground">
            {total || filters.q || filters.type || filters.show !== "active" ? "No products match." : "No products yet. Press Sync with Shopify to bring them in."}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="w-10 pl-4">
                  <Checkbox
                    aria-label="Select all"
                    checked={everyone}
                    indeterminate={selected.length > 0 && !everyone}
                    onCheckedChange={() => setSelected(everyone ? [] : products.map((p) => p.id))}
                  />
                </TableHead>
                <TableHead>Product</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Stock</TableHead>
                <TableHead className="text-right">In orders</TableHead>
                <TableHead className="text-right">Sold, 30 days</TableHead>
                <TableHead className="text-right">Cost</TableHead>
                <TableHead className="text-right">Price</TableHead>
                <TableHead className="pr-4 text-right">Margin</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {products.map((p) => (
                <TableRow key={p.id} data-state={selected.includes(p.id) ? "selected" : undefined}>
                  <TableCell className="pl-4">
                    <Checkbox
                      aria-label={`Select ${productName(p)}`}
                      checked={selected.includes(p.id)}
                      onCheckedChange={(on) => setSelected((s) => (on ? [...s, p.id] : s.filter((x) => x !== p.id)))}
                    />
                  </TableCell>
                  <TableCell>
                    <Link href={`/inventory/products/${p.id}`} className="group flex min-w-56 items-center gap-3">
                      <ProductThumb url={p.image_url} />
                      <span className="min-w-0 whitespace-normal">
                        <span className="line-clamp-2 font-medium group-hover:underline">{productName(p)}</span>
                        <span className="text-xs text-muted-foreground">{p.product_type}</span>
                      </span>
                    </Link>
                  </TableCell>
                  <TableCell>
                    <StockBadge status={p.status} state={p.stock_state} />
                  </TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{p.stock}</TableCell>
                  <TableCell className="text-right text-muted-foreground tabular-nums">{p.committed || "-"}</TableCell>
                  <TableCell className="text-right text-muted-foreground tabular-nums">{p.sold_30 || "-"}</TableCell>
                  <TableCell className="text-right text-muted-foreground tabular-nums">{p.cost === null ? "-" : formatTaka(p.cost)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatTaka(p.price)}
                    {p.compare_at_price !== null && p.compare_at_price > p.price && (
                      <span className="block text-xs text-muted-foreground line-through">{formatTaka(p.compare_at_price)}</span>
                    )}
                  </TableCell>
                  <TableCell className="pr-4 text-right text-muted-foreground tabular-nums">
                    {p.cost === null || !p.price ? "-" : `${Math.round(((p.price - p.cost) / p.price) * 100)}%`}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      {total > pageSize && (
        <nav className="flex items-center justify-between gap-2 text-sm" aria-label="Pages">
          <p className="text-muted-foreground">
            Page {page} of {Math.ceil(total / pageSize)}
          </p>
          <div className="flex gap-2">
            {page > 1 && (
              <Link href={href({ page: String(page - 1) })} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
                Previous
              </Link>
            )}
            {page * pageSize < total && (
              <Link href={href({ page: String(page + 1) })} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
                Next
              </Link>
            )}
          </div>
        </nav>
      )}
    </section>
  )
}

function Pick({
  label,
  items,
  value,
  onChange,
}: {
  label: string
  items: { value: string; label: string }[]
  value: string
  onChange: (value: string) => void
}) {
  return (
    <Select items={items} value={value} onValueChange={(v) => v && onChange(v as string)}>
      <SelectTrigger aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((i) => (
          <SelectItem key={i.value} value={i.value}>
            {i.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
