"use client"

import { LinkIcon, PhoneIcon, PlusIcon } from "lucide-react"
import Link from "next/link"
import { useState } from "react"
import { toast } from "sonner"

import { CopyButton } from "@/components/copy-button"
import { ProductThumb } from "@/components/product-thumb"
import { OrderStatusBadge } from "@/components/status-badges"
import { Button, buttonVariants } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import type { OrderStatus } from "@/lib/database.types"
import type { AbandonedCheckout } from "@/lib/integrations/shopify-checkouts"
import { formatTaka } from "@/lib/orders"

export interface CartOrder {
  id: string
  number: string
  status: OrderStatus
  at: string
}
export interface Cart extends AbandonedCheckout {
  order: CartOrder | null
}

const SHOW = [
  { value: "open", label: "Didn't order" },
  { value: "ordered", label: "Ordered" },
  { value: "all", label: "All" },
] as const
const PAGE = 50
const timeFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Dhaka" })

export function AbandonedView({ carts }: { carts: Cart[] }) {
  const [show, setShow] = useState<(typeof SHOW)[number]["value"]>("open")
  const [search, setSearch] = useState("")
  const [limit, setLimit] = useState(PAGE)
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const found = carts.filter((c) => {
    if (show !== "all" && Boolean(c.order) !== (show === "ordered")) return false
    const text = [c.name, c.phone, c.email, c.city, ...c.items.map((i) => i.name)].join(" ").toLowerCase()
    return words.every((w) => text.includes(w))
  })

  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by name, phone, email or product"
          aria-label="Search abandoned carts"
          className="h-9 min-w-48 flex-1"
        />
        <div role="radiogroup" aria-label="Show" className="flex gap-1">
          {SHOW.map((s) => (
            <Button key={s.value} role="radio" aria-checked={show === s.value} size="sm" variant={show === s.value ? "default" : "outline"} onClick={() => setShow(s.value)}>
              {s.label}
            </Button>
          ))}
        </div>
      </div>
      <div className="overflow-hidden rounded-xl border bg-background">
        <h2 className="flex min-h-12 items-center border-b px-4 text-base font-semibold">
          {found.length} cart{found.length === 1 ? "" : "s"}
        </h2>
        {found.length === 0 ? (
          <p className="px-6 py-14 text-center text-sm text-muted-foreground">No carts here.</p>
        ) : (
          <ul className="divide-y">
            {found.slice(0, limit).map((c) => (
              <CartRow key={c.id} cart={c} />
            ))}
          </ul>
        )}
      </div>
      {found.length > limit && (
        <Button variant="outline" className="justify-self-center" onClick={() => setLimit(limit + PAGE)}>
          Show more
        </Button>
      )}
    </section>
  )
}

function CartRow({ cart: c }: { cart: Cart }) {
  return (
    <li className="grid gap-3 px-4 py-3 text-sm md:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)_auto] md:items-start">
      <div className="min-w-0">
        <p className="truncate font-medium">{c.name || c.email || c.phone || "No name"}</p>
        {c.phone && (
          <p className="flex items-center gap-0.5 font-mono text-[13px]">
            {c.phone}
            <CopyButton value={c.phone} label="phone number" />
          </p>
        )}
        {c.email && <p className="truncate text-xs text-muted-foreground">{c.email}</p>}
        <p className="text-xs text-muted-foreground">
          {[c.city, timeFmt.format(new Date(c.createdAt))].filter(Boolean).join(", ")}
        </p>
      </div>
      <ul className="grid min-w-0 gap-1.5">
        {c.items.map((i, n) => (
          <li key={n} className="flex min-w-0 items-center gap-2">
            <ProductThumb url={i.image} className="size-8" />
            <span className="min-w-0">
              {i.name}
              {i.quantity > 1 && <span className="text-muted-foreground"> x {i.quantity}</span>}
            </span>
          </li>
        ))}
      </ul>
      <div className="grid gap-2 md:justify-items-end">
        <p className="font-medium tabular-nums md:text-right">
          {formatTaka(c.total)}
          {c.codes.length > 0 && <span className="block text-xs font-normal text-muted-foreground">With {c.codes.join(", ")}</span>}
        </p>
        {c.order ? (
          <p className="flex items-center gap-2">
            <Link href={`/orders/${c.order.id}`} className="font-medium underline-offset-4 hover:underline">
              {c.order.number}
            </Link>
            <OrderStatusBadge status={c.order.status} />
          </p>
        ) : (
          <div className="flex flex-wrap gap-1.5 md:justify-end">
            {c.phone && (
              <a href={`tel:${c.phone}`} className={buttonVariants({ size: "sm", variant: "outline" })}>
                <PhoneIcon />
                Call
              </a>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                navigator.clipboard.writeText(c.url).then(
                  () => toast.success("Copied. The link opens this cart again on the website."),
                  () => toast.error("Could not copy the link."),
                )
              }
            >
              <LinkIcon />
              Copy link
            </Button>
            <Link href={`/orders/new?cart=${c.id}`} className={buttonVariants({ size: "sm" })}>
              <PlusIcon />
              Make order
            </Link>
          </div>
        )}
      </div>
    </li>
  )
}
