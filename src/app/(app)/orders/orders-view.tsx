"use client"

import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  Loader2Icon,
  PhoneIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  SendIcon,
  XIcon,
} from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useEffect, useMemo, useRef, useState, useTransition } from "react"
import { toast } from "sonner"

import { showResult } from "@/components/action-result"
import { CopyButton } from "@/components/copy-button"
import { ConnectPrinterButton } from "@/components/printer/printer-buttons"
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/status-badges"
import { NO_CHANGE, StatusSelect } from "@/components/status-select"
import { Button, buttonVariants } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { OrderRow, OrderStatus, PaymentStatus } from "@/lib/database.types"
import { formatTaka, isOldOrder, ORDER_STATUSES, orderHistory, PAYMENT_STATUSES, SETTABLE_PAYMENT_STATUSES, steadfastConsignmentUrl } from "@/lib/orders"
import type { InvoiceCompany } from "@/lib/printer/render"
import { cn } from "@/lib/utils"

import { fetchOrdersAction, sendToSteadfastAction, syncOrderStatusAction, updateStatusesAction } from "./actions"
import { OrderAction } from "./order-action"

/** Which orders the list shows: those since Shopify, the older ones, or both. */
export type OrderAge = "new" | "old" | "all"
const AGES = [
  { value: "new", label: "New orders" },
  { value: "old", label: "Old orders" },
  { value: "all", label: "New and old" },
]

type Busy = "fetch" | "sync" | "send" | "update" | null

/** How long typing must pause before the search runs. */
const SEARCH_DEBOUNCE_MS = 400

/** Info toast shown while a long action runs. */
const NOTICES: Partial<Record<Exclude<Busy, null> | "fetchAll", { title: string; description: string }>> = {
  fetch: { title: "Fetching new orders", description: "Getting new orders from Shopify." },
  fetchAll: {
    title: "Fetching all your orders",
    description: "This can take a few minutes. Do not close the tab.",
  },
  sync: { title: "Syncing order status", description: "This can take a few minutes. Do not close the tab." },
  send: { title: "Sending to Steadfast", description: "Booking parcels in Steadfast. Do not close the tab." },
}

export function OrdersView({
  orders,
  total,
  totalAmount,
  page,
  pageSize,
  q,
  status,
  payment: paymentFilter,
  age,
  oldMatches,
  company,
  shopifyConnected,
  steadfastConnected,
  firstFetchDone,
}: {
  orders: OrderRow[]
  total: number
  /** Sum of the matching orders' totals, cancelled ones left out unless you filter for them. */
  totalAmount: number
  page: number
  pageSize: number
  q: string
  status: OrderStatus | null
  payment: PaymentStatus | null
  age: OrderAge
  /** Old orders that match the search while the list shows the new ones. */
  oldMatches: number
  company: InvoiceCompany
  shopifyConnected: boolean
  steadfastConnected: boolean
  firstFetchDone: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [payment, setPayment] = useState(NO_CHANGE)
  const [orderStatus, setOrderStatus] = useState(NO_CHANGE)
  const [busy, setBusy] = useState<Busy>(null)
  const [, startTransition] = useTransition()
  // Page, filter and search changes: show which control is loading and dim the list until the data arrives.
  const [navPending, startNav] = useTransition()
  const [navTarget, setNavTarget] = useState<string | null>(null)

  // Only keep selections that are still on screen.
  const visibleIds = useMemo(() => new Set(orders.map((o) => o.id)), [orders])
  // Old orders can only be looked at, so they have no checkbox.
  const selectable = orders.filter((o) => !isOldOrder(o))
  const selectedIds = [...selected].filter((id) => visibleIds.has(id))
  const allSelected = selectable.length > 0 && selectedIds.length === selectable.length

  function toggle(id: string, on: boolean) {
    setSelected((s) => {
      const next = new Set(s)
      if (on) next.add(id)
      else next.delete(id)
      return next
    })
  }

  function run(kind: Exclude<Busy, null>, fn: () => Promise<Parameters<typeof showResult>[0]>, after?: () => void) {
    setBusy(kind)
    const notice = NOTICES[kind === "fetch" && !firstFetchDone ? "fetchAll" : kind]
    const noticeId = notice
      ? toast.info(notice.title, { description: notice.description, duration: Infinity, closeButton: false })
      : undefined
    startTransition(async () => {
      try {
        const result = await fn()
        showResult(result)
        if (result.ok || result.message.startsWith("Sent")) after?.()
      } catch {
        showResult({ ok: false, message: "Something went wrong. Please try again." })
      } finally {
        if (noticeId !== undefined) toast.dismiss(noticeId)
        setBusy(null)
      }
    })
  }

  function navigate(
    target: string,
    params: { q?: string; status?: string | null; payment?: string | null; age?: string; page?: number },
  ) {
    const sp = new URLSearchParams()
    const nextQ = params.q ?? q
    const nextStatus = params.status === undefined ? status : params.status
    const nextPayment = params.payment === undefined ? paymentFilter : params.payment
    if (nextQ) sp.set("q", nextQ)
    if (nextStatus) sp.set("status", nextStatus)
    if (nextPayment) sp.set("payment", nextPayment)
    const nextAge = params.age ?? age
    if (nextAge !== "new") sp.set("age", nextAge)
    if (params.page && params.page > 1) sp.set("page", String(params.page))
    setSelected(new Set())
    setNavTarget(target)
    startNav(() => router.push(sp.size ? `${pathname}?${sp}` : pathname))
  }
  const loadingNav = (target: string) => navPending && navTarget === target

  // Search as you type: wait until typing stops for a moment so the server isn't asked on every key.
  const [search, setSearch] = useState(q)
  const lastQ = useRef(q)
  useEffect(() => {
    // Keep the box in step when the URL changes some other way (back button, clearing filters).
    if (q !== lastQ.current) {
      lastQ.current = q
      setSearch(q)
    }
  }, [q])
  useEffect(() => {
    const term = search.trim()
    if (term === lastQ.current) return
    const timer = setTimeout(() => {
      lastQ.current = term
      navigate("search", { q: term, page: 1 })
    }, SEARCH_DEBOUNCE_MS)
    return () => clearTimeout(timer)
    // navigate changes every render; only the typed text should restart the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search])

  const pages = Math.max(1, Math.ceil(total / pageSize))
  const hasSelection = selectedIds.length > 0

  return (
    <div className="grid gap-4">
      {/* Thin progress bar while a page, filter or search is loading */}
      <div
        aria-hidden
        className={cn(
          "pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 origin-left bg-foreground transition-opacity",
          navPending ? "animate-[loading-bar_1.2s_ease-in-out_infinite] opacity-100" : "opacity-0",
        )}
      />
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Orders</h1>
          <p className="text-sm text-muted-foreground">
            {total.toLocaleString("en-US")} {age === "old" ? "old " : ""}order{total === 1 ? "" : "s"}
            {status || paymentFilter || q ? " match" : " in total"}
            <span className="mx-1.5">·</span>
            <span className="font-medium text-foreground tabular-nums">{formatTaka(totalAmount)}</span>
          </p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
          <Link href="/orders/new" className={cn(buttonVariants({ variant: "outline" }), "col-span-2 sm:col-span-1")}>
            <PlusIcon />
            New order
          </Link>
          <Button
            onClick={() => run("fetch", fetchOrdersAction)}
            disabled={busy !== null || !shopifyConnected}
            title={shopifyConnected ? undefined : "Connect Shopify in Settings first"}
          >
            {busy === "fetch" ? <Loader2Icon className="animate-spin" /> : <DownloadIcon />}
            {busy === "fetch" ? (firstFetchDone ? "Fetching…" : "Fetching all…") : "Fetch Orders"}
          </Button>
          <Button
            variant="outline"
            onClick={() => run("sync", syncOrderStatusAction)}
            disabled={busy !== null || !steadfastConnected || !shopifyConnected}
            title={
              steadfastConnected && shopifyConnected
                ? "Checks Pending and Processing orders in Steadfast, then updates DakghorOS and Shopify"
                : "Connect Shopify and Steadfast in Settings first"
            }
          >
            {busy === "sync" ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            <span className="truncate">{busy === "sync" ? "Syncing…" : "Sync Order Status"}</span>
          </Button>
          <div className="col-span-2 sm:col-span-1 [&>button]:w-full">
            <ConnectPrinterButton />
          </div>
        </div>
      </div>

      {(!shopifyConnected || !steadfastConnected) && (
        <p className="rounded-lg border border-dashed px-4 py-3 text-sm text-muted-foreground">
          {!shopifyConnected && !steadfastConnected
            ? "Connect Shopify and Steadfast"
            : !shopifyConnected
              ? "Connect Shopify"
              : "Connect Steadfast"}{" "}
          in{" "}
          <Link href="/settings?tab=integrations" className="font-medium text-foreground underline underline-offset-4">
            Settings
          </Link>{" "}
          to fetch, send and sync orders.
        </p>
      )}

      {/* Filters */}
      <div className="grid gap-2 sm:flex sm:items-center">
        <div className="relative w-full sm:flex-1">
          {loadingNav("search") ? (
            <Loader2Icon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          ) : (
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          )}
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order ID, name or phone"
            aria-label="Search orders"
            className="h-9 pl-8"
            type="search"
          />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <FilterSelect
            label="New or old orders"
            options={AGES}
            value={age}
            loading={loadingNav("age")}
            onChange={(v) => navigate("age", { age: v ?? "new", page: 1 })}
            className="col-span-2 sm:w-36"
          />
          <FilterSelect
            label="Order status"
            allLabel="All orders"
            options={ORDER_STATUSES}
            value={status}
            loading={loadingNav("status")}
            onChange={(v) => navigate("status", { status: v, page: 1 })}
          />
          <FilterSelect
            label="Payment status"
            allLabel="All payments"
            options={PAYMENT_STATUSES}
            value={paymentFilter}
            loading={loadingNav("payment")}
            onChange={(v) => navigate("payment", { payment: v, page: 1 })}
          />
        </div>
      </div>

      {oldMatches > 0 && (
        <p className="text-sm text-muted-foreground">
          {oldMatches.toLocaleString("en-US")} old order{oldMatches === 1 ? "" : "s"} match{oldMatches === 1 ? "es" : ""} too.{" "}
          <button
            type="button"
            className="font-medium text-foreground underline underline-offset-4"
            onClick={() => navigate("age", { age: "all", page: 1 })}
          >
            Show them
          </button>
        </p>
      )}

      {/* Bulk actions */}
      <div
        className={cn(
          "flex flex-col gap-2 rounded-lg border bg-muted/40 p-3 sm:flex-row sm:flex-wrap sm:items-center",
          !hasSelection && "hidden",
        )}
      >
        <div className="flex items-center justify-between gap-2 sm:mr-auto">
          <span className="text-sm font-medium">{selectedIds.length} selected</span>
          <Button variant="ghost" size="sm" onClick={() => setSelected(new Set())}>
            <XIcon />
            Clear
          </Button>
        </div>
        <StatusSelect label="Payment" options={SETTABLE_PAYMENT_STATUSES} value={payment} onChange={setPayment} />
        <StatusSelect label="Order" options={ORDER_STATUSES} value={orderStatus} onChange={setOrderStatus} />
        <div className="grid grid-cols-2 gap-2 sm:flex">
          <Button
            variant="outline"
            disabled={busy !== null || (payment === NO_CHANGE && orderStatus === NO_CHANGE)}
            onClick={() =>
              run(
                "update",
                () =>
                  updateStatusesAction({
                    ids: selectedIds,
                    paymentStatus: payment === NO_CHANGE ? null : payment,
                    orderStatus: orderStatus === NO_CHANGE ? null : orderStatus,
                  }),
                () => {
                  setPayment(NO_CHANGE)
                  setOrderStatus(NO_CHANGE)
                  setSelected(new Set())
                },
              )
            }
          >
            {busy === "update" && <Loader2Icon className="animate-spin" />}
            Update
          </Button>
          <Button
            disabled={busy !== null || !steadfastConnected}
            onClick={() => run("send", () => sendToSteadfastAction(selectedIds), () => setSelected(new Set()))}
          >
            {busy === "send" ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
            Send
          </Button>
        </div>
      </div>

      {/* Desktop table */}
      <div
        aria-busy={navPending}
        className={cn("hidden overflow-hidden rounded-lg border transition-opacity md:block", navPending && "opacity-50")}
      >
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/40 hover:bg-muted/40">
              <TableHead className="w-10 pl-4">
                <Checkbox
                  aria-label="Select all orders on this page"
                  checked={allSelected}
                  indeterminate={hasSelection && !allSelected}
                  disabled={selectable.length === 0}
                  onCheckedChange={(on) => setSelected(on ? new Set(selectable.map((o) => o.id)) : new Set())}
                />
              </TableHead>
              <TableHead>Order ID</TableHead>
              <TableHead>Date</TableHead>
              <TableHead>Consignment ID</TableHead>
              <TableHead>Full Name</TableHead>
              <TableHead>Phone Number</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Payment Status</TableHead>
              <TableHead>Order Status</TableHead>
              <TableHead className="pr-4 text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orders.map((order) => (
              <TableRow key={order.id} data-state={selected.has(order.id) ? "selected" : undefined}>
                <TableCell className="pl-4">
                  {!isOldOrder(order) && (
                    <Checkbox
                      aria-label={`Select ${order.order_number}`}
                      checked={selected.has(order.id)}
                      onCheckedChange={(on) => toggle(order.id, on)}
                    />
                  )}
                </TableCell>
                <TableCell className="font-medium">
                  <div className="flex items-center gap-0.5">
                    <Link href={`/orders/${order.id}`} className={cn("underline-offset-4 hover:underline", struck(order))}>
                      {order.order_number}
                    </Link>
                    <CopyButton value={order.order_number} label="order ID" />
                  </div>
                </TableCell>
                <TableCell className={cn("whitespace-nowrap", struck(order))}>
                  <OrderDate value={order.shopify_created_at} />
                </TableCell>
                <TableCell className={struck(order)}>
                  <ConsignmentLink order={order} />
                </TableCell>
                <TableCell className={cn("max-w-56 truncate", struck(order))}>{order.customer_name || "-"}</TableCell>
                <TableCell className="font-mono text-[13px]">
                  <div className="flex items-center gap-0.5">
                    <span className={struck(order)}>{order.phone || "-"}</span>
                    {order.phone && <CopyButton value={order.phone} label="phone number" />}
                  </div>
                </TableCell>
                <TableCell className={cn("text-right tabular-nums", struck(order))}>
                  {formatTaka(Number(order.total_amount))}
                </TableCell>
                <TableCell>
                  <PaymentStatusBadge status={order.payment_status} />
                </TableCell>
                <TableCell>
                  <OrderStatusBadge status={order.order_status} />
                </TableCell>
                <TableCell className="pr-4 text-right">
                  <OrderAction order={order} company={company} steadfastConnected={steadfastConnected} disabled={busy !== null} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {orders.length === 0 && <EmptyState filtered={Boolean(q || status || paymentFilter || age !== "new")} />}
      </div>

      {/* Mobile cards */}
      <div aria-busy={navPending} className={cn("grid gap-2 transition-opacity md:hidden", navPending && "opacity-50")}>
        {selectable.length > 0 && (
          <label className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
            <Checkbox
              checked={allSelected}
              indeterminate={hasSelection && !allSelected}
              onCheckedChange={(on) => setSelected(on ? new Set(selectable.map((o) => o.id)) : new Set())}
            />
            Select all on this page
          </label>
        )}
        {orders.map((order) => (
          <div
            key={order.id}
            className={cn("flex gap-3 rounded-lg border p-3", selected.has(order.id) && "border-foreground/40 bg-muted/40")}
          >
            {!isOldOrder(order) && (
              <Checkbox
                className="mt-1"
                aria-label={`Select ${order.order_number}`}
                checked={selected.has(order.id)}
                onCheckedChange={(on) => toggle(order.id, on)}
              />
            )}
            <div className="grid min-w-0 flex-1 gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1">
                  <Link href={`/orders/${order.id}`} className={cn("font-semibold underline-offset-4 hover:underline", struck(order))}>
                    {order.order_number}
                  </Link>
                  <CopyButton value={order.order_number} label="order ID" className="size-8" />
                  <span className={cn("truncate text-xs text-muted-foreground", struck(order))}>
                    <ConsignmentLink order={order} />
                  </span>
                </div>
                <OrderAction order={order} company={company} steadfastConnected={steadfastConnected} disabled={busy !== null} />
              </div>
              <p className={cn("truncate text-sm", struck(order))}>{order.customer_name || "-"}</p>
              <p className="text-xs text-muted-foreground">{orderDateTimeFmt.format(new Date(order.shopify_created_at))}</p>
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-1">
                  <span className={cn("font-mono text-[13px] text-muted-foreground", struck(order))}>{order.phone || "-"}</span>
                  {order.phone && (
                    <>
                      <CopyButton value={order.phone} label="phone number" className="size-8" />
                      <a
                        href={`tel:${order.phone}`}
                        aria-label={`Call ${order.customer_name || order.phone}`}
                        className={cn(buttonVariants({ variant: "outline", size: "icon" }), "size-8 text-money-in")}
                      >
                        <PhoneIcon className="size-3.5" />
                      </a>
                    </>
                  )}
                </div>
                <span className={cn("text-sm font-medium tabular-nums", struck(order))}>
                  {formatTaka(Number(order.total_amount))}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <PaymentStatusBadge status={order.payment_status} />
                <OrderStatusBadge status={order.order_status} />
              </div>
            </div>
          </div>
        ))}
        {orders.length === 0 && (
          <div className="rounded-lg border">
            <EmptyState filtered={Boolean(q || status || paymentFilter || age !== "new")} />
          </div>
        )}
      </div>

      {/* Pagination */}
      {pages > 1 && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">
            Page {page} of {pages}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1 || navPending}
              onClick={() => navigate("prev", { page: page - 1 })}
            >
              {loadingNav("prev") ? <Loader2Icon className="animate-spin" /> : <ChevronLeftIcon />}
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= pages || navPending}
              onClick={() => navigate("next", { page: page + 1 })}
            >
              Next
              {loadingNav("next") ? <Loader2Icon className="animate-spin" /> : <ChevronRightIcon />}
            </Button>
          </div>
        </div>
      )}

    </div>
  )
}

// When the customer placed the order (Shopify's createdAt), in Bangladesh time on every device.
const orderDateFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dhaka" })
const orderTimeFmt = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Dhaka" })
const orderDateTimeFmt = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
  timeZone: "Asia/Dhaka",
})

function OrderDate({ value }: { value: string }) {
  const d = new Date(value)
  return (
    <div className="leading-tight">
      <p className="text-sm">{orderDateFmt.format(d)}</p>
      <p className="text-xs text-muted-foreground">{orderTimeFmt.format(d)}</p>
    </div>
  )
}

/** Cancelled orders are struck through, like in Shopify. */
const struck = (order: OrderRow) => (order.order_status === "cancelled" ? "text-muted-foreground line-through" : undefined)

function ConsignmentLink({ order }: { order: OrderRow }) {
  const id = order.steadfast_consignment_id
  const old = orderHistory(order).consignment
  if (old) return <span className="font-mono text-[13px]">{old}</span>
  if (!id) return <span className="text-muted-foreground">-</span>
  return (
    <a
      href={steadfastConsignmentUrl(id)}
      target="_blank"
      rel="noreferrer"
      className="font-mono text-[13px] underline-offset-4 hover:underline"
      title="Open in Steadfast"
    >
      {id}
    </a>
  )
}

function EmptyState({ filtered }: { filtered: boolean }) {
  return (
    <div className="px-6 py-14 text-center">
      <p className="font-medium">{filtered ? "No orders match" : "No orders yet"}</p>
      <p className="mt-1 text-sm text-muted-foreground">
        {filtered ? "Try a different search or status." : "Click Fetch Orders to bring in your Shopify orders."}
      </p>
    </div>
  )
}

const ALL = "__all__"

function FilterSelect({
  label,
  allLabel,
  options,
  value,
  loading,
  onChange,
  className,
}: {
  label: string
  /** The choice for no filter; leave it out when one of the options is always picked. */
  allLabel?: string
  options: { value: string; label: string }[]
  value: string | null
  loading: boolean
  onChange: (value: string | null) => void
  className?: string
}) {
  const items = allLabel ? [{ value: ALL, label: allLabel }, ...options] : options
  return (
    <Select
      items={items}
      value={value ?? ALL}
      onValueChange={(v) => onChange(v === ALL || !v ? null : (v as string))}
    >
      <SelectTrigger aria-label={label} className={cn("h-9 w-full sm:w-44", className)}>
        {loading && <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />}
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
