"use client"

import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  Loader2Icon,
  RefreshCwIcon,
  SearchIcon,
  SendIcon,
  XIcon,
} from "lucide-react"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import { useMemo, useState, useTransition } from "react"
import { toast } from "sonner"

import { showResult } from "@/components/action-result"
import { ConnectPrinterButton, PrintButton } from "@/components/printer/printer-buttons"
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/status-badges"
import { NO_CHANGE, StatusSelect } from "@/components/status-select"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import type { OrderRow, OrderStatus, PaymentStatus } from "@/lib/database.types"
import { formatTaka, ORDER_STATUSES, PAYMENT_STATUSES, SETTABLE_PAYMENT_STATUSES, steadfastConsignmentUrl } from "@/lib/orders"
import type { InvoiceCompany } from "@/lib/printer/render"
import { cn } from "@/lib/utils"

import { fetchOrdersAction, sendToSteadfastAction, syncOrderStatusAction, updateStatusesAction } from "./actions"

type Busy = "fetch" | "sync" | "send" | "update" | null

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
  page,
  pageSize,
  q,
  status,
  payment: paymentFilter,
  company,
  shopifyConnected,
  steadfastConnected,
  firstFetchDone,
}: {
  orders: OrderRow[]
  total: number
  page: number
  pageSize: number
  q: string
  status: OrderStatus | null
  payment: PaymentStatus | null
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
  const [confirmSend, setConfirmSend] = useState(false)
  const [, startTransition] = useTransition()
  // Page, filter and search changes: show which control is loading and dim the list until the data arrives.
  const [navPending, startNav] = useTransition()
  const [navTarget, setNavTarget] = useState<string | null>(null)

  // Only keep selections that are still on screen.
  const visibleIds = useMemo(() => new Set(orders.map((o) => o.id)), [orders])
  const selectedIds = [...selected].filter((id) => visibleIds.has(id))
  const allSelected = orders.length > 0 && selectedIds.length === orders.length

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
    params: { q?: string; status?: string | null; payment?: string | null; page?: number },
  ) {
    const sp = new URLSearchParams()
    const nextQ = params.q ?? q
    const nextStatus = params.status === undefined ? status : params.status
    const nextPayment = params.payment === undefined ? paymentFilter : params.payment
    if (nextQ) sp.set("q", nextQ)
    if (nextStatus) sp.set("status", nextStatus)
    if (nextPayment) sp.set("payment", nextPayment)
    if (params.page && params.page > 1) sp.set("page", String(params.page))
    setSelected(new Set())
    setNavTarget(target)
    startNav(() => router.push(sp.size ? `${pathname}?${sp}` : pathname))
  }
  const loadingNav = (target: string) => navPending && navTarget === target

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
            {total} order{total === 1 ? "" : "s"}
            {status || paymentFilter || q ? " match" : " in total"}
          </p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:flex-wrap">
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
          <Link href="/settings" className="font-medium text-foreground underline underline-offset-4">
            Settings
          </Link>{" "}
          to fetch, send and sync orders.
        </p>
      )}

      {/* Filters */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <form
          className="relative w-full sm:max-w-xs"
          onSubmit={(e) => {
            e.preventDefault()
            navigate("search", { q: String(new FormData(e.currentTarget).get("q") ?? "").trim(), page: 1 })
          }}
        >
          {loadingNav("search") ? (
            <Loader2Icon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 animate-spin text-muted-foreground" />
          ) : (
            <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          )}
          <Input
            key={q}
            name="q"
            defaultValue={q}
            placeholder="Search order ID, name or phone"
            className="h-9 pl-8"
            type="search"
          />
        </form>
        <div className="grid gap-1.5 sm:justify-items-end">
          <FilterChips
            label="Order"
            options={ORDER_STATUSES}
            value={status}
            loading={(v) => loadingNav(`status-${v ?? "all"}`)}
            onPick={(v) => navigate(`status-${v ?? "all"}`, { status: v, page: 1 })}
          />
          <FilterChips
            label="Payment"
            options={PAYMENT_STATUSES}
            value={paymentFilter}
            loading={(v) => loadingNav(`payment-${v ?? "all"}`)}
            onPick={(v) => navigate(`payment-${v ?? "all"}`, { payment: v, page: 1 })}
          />
        </div>
      </div>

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
          <Button disabled={busy !== null || !steadfastConnected} onClick={() => setConfirmSend(true)}>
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
                  onCheckedChange={(on) => setSelected(on ? new Set(orders.map((o) => o.id)) : new Set())}
                />
              </TableHead>
              <TableHead>Order ID</TableHead>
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
                  <Checkbox
                    aria-label={`Select ${order.order_number}`}
                    checked={selected.has(order.id)}
                    onCheckedChange={(on) => toggle(order.id, on)}
                  />
                </TableCell>
                <TableCell className={cn("font-medium", struck(order))}>
                  <Link href={`/orders/${order.id}`} className="underline-offset-4 hover:underline">
                    {order.order_number}
                  </Link>
                </TableCell>
                <TableCell className={struck(order)}>
                  <ConsignmentLink id={order.steadfast_consignment_id} />
                </TableCell>
                <TableCell className={cn("max-w-56 truncate", struck(order))}>{order.customer_name || "-"}</TableCell>
                <TableCell className={cn("font-mono text-[13px]", struck(order))}>{order.phone || "-"}</TableCell>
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
                  <PrintButton order={order} company={company} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {orders.length === 0 && <EmptyState filtered={Boolean(q || status || paymentFilter)} />}
      </div>

      {/* Mobile cards */}
      <div aria-busy={navPending} className={cn("grid gap-2 transition-opacity md:hidden", navPending && "opacity-50")}>
        {orders.length > 0 && (
          <label className="flex items-center gap-2 px-1 text-sm text-muted-foreground">
            <Checkbox
              checked={allSelected}
              indeterminate={hasSelection && !allSelected}
              onCheckedChange={(on) => setSelected(on ? new Set(orders.map((o) => o.id)) : new Set())}
            />
            Select all on this page
          </label>
        )}
        {orders.map((order) => (
          <div
            key={order.id}
            className={cn("flex gap-3 rounded-lg border p-3", selected.has(order.id) && "border-foreground/40 bg-muted/40")}
          >
            <Checkbox
              className="mt-1"
              aria-label={`Select ${order.order_number}`}
              checked={selected.has(order.id)}
              onCheckedChange={(on) => toggle(order.id, on)}
            />
            <div className="grid min-w-0 flex-1 gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className={cn("flex min-w-0 items-baseline gap-2", struck(order))}>
                  <Link href={`/orders/${order.id}`} className="font-semibold underline-offset-4 hover:underline">
                    {order.order_number}
                  </Link>
                  <span className="truncate text-xs text-muted-foreground">
                    <ConsignmentLink id={order.steadfast_consignment_id} />
                  </span>
                </div>
                <PrintButton order={order} company={company} />
              </div>
              <p className={cn("truncate text-sm", struck(order))}>{order.customer_name || "-"}</p>
              <div className="flex items-center justify-between gap-2">
                <a href={`tel:${order.phone}`} className={cn("w-fit font-mono text-[13px] text-muted-foreground", struck(order))}>
                  {order.phone || "-"}
                </a>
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
            <EmptyState filtered={Boolean(q || status || paymentFilter)} />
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

      {/* Confirm sending (it books real parcels) */}
      <Dialog open={confirmSend} onOpenChange={setConfirmSend}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Send {selectedIds.length} order{selectedIds.length === 1 ? "" : "s"} to Steadfast?
            </DialogTitle>
            <DialogDescription>
              This books real parcels. Only Pending or Hold orders that were never sent go through, and they become
              Processing. COD is the order total, or 0 if the order is already paid.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
            <Button
              onClick={() => {
                setConfirmSend(false)
                run(
                  "send",
                  () => sendToSteadfastAction(selectedIds),
                  () => setSelected(new Set()),
                )
              }}
            >
              <SendIcon />
              Send
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

/** Cancelled orders are struck through, like in Shopify. */
const struck = (order: OrderRow) => (order.order_status === "cancelled" ? "text-muted-foreground line-through" : undefined)

function ConsignmentLink({ id }: { id: number | null }) {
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

function FilterChips({
  label,
  options,
  value,
  loading,
  onPick,
}: {
  label: string
  options: { value: string; label: string }[]
  value: string | null
  loading: (value: string | null) => boolean
  onPick: (value: string | null) => void
}) {
  return (
    <div className="-mx-4 flex items-center gap-1 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 sm:pb-0">
      <span className="mr-1 shrink-0 text-xs text-muted-foreground">{label}</span>
      {[{ value: null, label: "All" }, ...options].map((s) => (
        <button
          key={s.label}
          type="button"
          onClick={() => onPick(s.value)}
          className={cn(
            "flex shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
            value === s.value && "border-foreground bg-foreground text-background hover:text-background",
          )}
        >
          {loading(s.value) && <Loader2Icon className="size-3 animate-spin" />}
          {s.label}
        </button>
      ))}
    </div>
  )
}
