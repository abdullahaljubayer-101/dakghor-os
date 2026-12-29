"use client"

import { Loader2Icon, RefreshCwIcon, SearchIcon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { CopyButton } from "@/components/copy-button"
import { Button, buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { CustomerListRow } from "@/lib/database.types"
import { formatTaka } from "@/lib/orders"

import { syncCustomersAction } from "./actions"

export function SyncCustomersButton() {
  const [pending, start] = useTransition()
  return (
    <Button variant="outline" disabled={pending} onClick={() => start(async () => showResult(await syncCustomersAction()))}>
      {pending ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
      Sync with Shopify
    </Button>
  )
}

const SHOW = [
  { value: "all", label: "All customers" },
  { value: "returning", label: "Came back" },
  { value: "no-orders", label: "No orders" },
  { value: "subscribed", label: "Email subscribers" },
]
const SORT = [
  { value: "newest", label: "Newest first" },
  { value: "last", label: "Last order" },
  { value: "orders", label: "Most orders" },
  { value: "spent", label: "Spent the most" },
]
const dateFmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Asia/Dhaka" })

interface Filters {
  q: string
  show: string
  sort: string
}

export function CustomersView({
  customers,
  total,
  page,
  pageSize,
  filters,
}: {
  customers: CustomerListRow[]
  total: number
  page: number
  pageSize: number
  filters: Filters
}) {
  const router = useRouter()
  const [q, setQ] = useState(filters.q)
  const [loading, startLoading] = useTransition()
  const href = (change: Partial<Filters & { page: string }>) =>
    `/customers?${new URLSearchParams(Object.entries({ ...filters, ...change }).filter(([, v]) => v))}`
  const go = (change: Partial<Filters>) => startLoading(() => router.push(href(change), { scroll: false }))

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
          <Input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name, phone or email"
            aria-label="Search customers"
            className="pl-8"
          />
        </form>
        <Pick label="Show" items={SHOW} value={filters.show} onChange={(show) => go({ show })} />
        <Pick label="Sort" items={SORT} value={filters.sort} onChange={(sort) => go({ sort })} />
        {loading && <Loader2Icon className="size-4 animate-spin text-muted-foreground" />}
      </div>

      <div className="overflow-hidden rounded-xl border bg-background">
        <h2 className="flex min-h-12 items-center border-b px-4 text-base font-semibold">
          {total} customer{total === 1 ? "" : "s"}
        </h2>
        {customers.length === 0 ? (
          <p className="px-6 py-14 text-center text-sm text-muted-foreground">
            {filters.q || filters.show !== "all" ? "No customers match." : "No customers yet. Press Sync with Shopify to bring them in."}
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="pl-4">Customer</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>City</TableHead>
                <TableHead className="text-right">Orders</TableHead>
                <TableHead className="text-right">Spent</TableHead>
                <TableHead className="pr-4 text-right">Last order</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {customers.map((c) => {
                const phone = c.phone ?? c.address_phone
                return (
                  <TableRow key={c.id}>
                    <TableCell className="max-w-72 pl-4">
                      <Link href={`/customers/${c.id}`} className="block truncate font-medium underline-offset-4 hover:underline">
                        {c.name || c.email || phone || "No name"}
                      </Link>
                      {c.email && <span className="block truncate text-xs text-muted-foreground">{c.email}</span>}
                    </TableCell>
                    <TableCell className="font-mono text-[13px]">
                      <div className="flex items-center gap-0.5">
                        {phone || "-"}
                        {phone && <CopyButton value={phone} label="phone number" />}
                      </div>
                    </TableCell>
                    <TableCell className="max-w-40 truncate text-muted-foreground">{c.city || "-"}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {c.orders}
                      {c.cancelled > 0 && <span className="block text-xs text-muted-foreground">{c.cancelled} cancelled</span>}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatTaka(Number(c.spent))}</TableCell>
                    <TableCell className="pr-4 text-right whitespace-nowrap text-muted-foreground">
                      {c.last_order_at ? dateFmt.format(new Date(c.last_order_at)) : "-"}
                    </TableCell>
                  </TableRow>
                )
              })}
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
              <Link href={href({ page: String(page - 1) })} className={buttonVariants({ variant: "outline", size: "sm" })}>
                Previous
              </Link>
            )}
            {page * pageSize < total && (
              <Link href={href({ page: String(page + 1) })} className={buttonVariants({ variant: "outline", size: "sm" })}>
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
