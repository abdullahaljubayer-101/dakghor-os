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
import type { OrderRow, OrderStatus } from "@/lib/database.types"
import { ORDER_STATUSES, PAYMENT_STATUSES } from "@/lib/orders"
import type { InvoiceCompany } from "@/lib/printer/render"
import { cn } from "@/lib/utils"

import { fetchOrdersAction, sendToSteadfastAction, syncSteadfastAction, updateStatusesAction } from "./actions"

type Busy = "fetch" | "sync" | "send" | "update" | null

export function OrdersView({
  orders,
  total,
  page,
  pageSize,
  q,
  status,
  company,
  shopifyConnected,
  steadfastConnected,
  firstFetchDone,
  firstSyncDone,
}: {
  orders: OrderRow[]
  total: number
  page: number
  pageSize: number
  q: string
  status: OrderStatus | null
  company: InvoiceCompany
  shopifyConnected: boolean
  steadfastConnected: boolean
  firstFetchDone: boolean
  firstSyncDone: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [payment, setPayment] = useState(NO_CHANGE)
  const [orderStatus, setOrderStatus] = useState(NO_CHANGE)
  const [busy, setBusy] = useState<Busy>(null)
  const [confirmSend, setConfirmSend] = useState(false)
  const [, startTransition] = useTransition()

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
    startTransition(async () => {
      try {
        const result = await fn()
        showResult(result)
        if (result.ok || result.message.startsWith("Sent")) after?.()
      } catch {
        showResult({ ok: false, message: "Something went wrong. Please try again." })
      } finally {
        setBusy(null)
      }
    })
  }

  function navigate(params: { q?: string; status?: string | null; page?: number }) {
    const sp = new URLSearchParams()
    const nextQ = params.q ?? q
    const nextStatus = params.status === undefined ? status : params.status
    if (nextQ) sp.set("q", nextQ)
    if (nextStatus) sp.set("status", nextStatus)
    if (params.page && params.page > 1) sp.set("page", String(params.page))
    setSelected(new Set())
    router.push(sp.size ? `${pathname}?${sp}` : pathname)
  }

  const pages = Math.max(1, Math.ceil(total / pageSize))
  const hasSelection = selectedIds.length > 0

  return (
    <div className="grid gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Orders</h1>
          <p className="text-sm text-muted-foreground">
            {total} order{total === 1 ? "" : "s"}
            {status || q ? " match" : " in total"}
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
            onClick={() => run("sync", syncSteadfastAction)}
            disabled={busy !== null || !steadfastConnected}
            title={
              steadfastConnected
                ? firstSyncDone
                  ? "Checks every Processing order in Steadfast"
                  : "First sync: checks every open order in Steadfast"
                : "Connect Steadfast in Settings first"
            }
          >
            {busy === "sync" ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
            <span className="truncate">{busy === "sync" ? "Syncing…" : "Sync Status from Steadfast"}</span>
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
            navigate({ q: String(new FormData(e.currentTarget).get("q") ?? "").trim(), page: 1 })
          }}
        >
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            key={q}
            name="q"
            defaultValue={q}
            placeholder="Search order ID, name or phone"
            className="h-9 pl-8"
            type="search"
          />
        </form>
        <div className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0 sm:pb-0">
          {[{ value: null, label: "All" }, ...ORDER_STATUSES].map((s) => (
            <button
              key={s.label}
              type="button"
              onClick={() => navigate({ status: s.value, page: 1 })}
              className={cn(
                "shrink-0 rounded-full border px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground",
                status === s.value && "border-foreground bg-foreground text-background hover:text-background",
              )}
            >
              {s.label}
            </button>
          ))}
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
        <StatusSelect label="Payment" options={PAYMENT_STATUSES} value={payment} onChange={setPayment} />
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
      <div className="hidden overflow-hidden rounded-lg border md:block">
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
              <TableHead>Full Name</TableHead>
              <TableHead>Phone Number</TableHead>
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
                <TableCell className="font-medium">
                  <Link href={`/orders/${order.id}`} className="underline-offset-4 hover:underline">
                    {order.order_number}
                  </Link>
                </TableCell>
                <TableCell className="max-w-56 truncate">{order.customer_name || "-"}</TableCell>
                <TableCell className="font-mono text-[13px]">{order.phone || "-"}</TableCell>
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
        {orders.length === 0 && <EmptyState filtered={Boolean(q || status)} />}
      </div>

      {/* Mobile cards */}
      <div className="grid gap-2 md:hidden">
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
                <Link href={`/orders/${order.id}`} className="font-semibold underline-offset-4 hover:underline">
                  {order.order_number}
                </Link>
                <PrintButton order={order} company={company} />
              </div>
              <p className="truncate text-sm">{order.customer_name || "-"}</p>
              <a href={`tel:${order.phone}`} className="w-fit font-mono text-[13px] text-muted-foreground">
                {order.phone || "-"}
              </a>
              <div className="flex flex-wrap gap-1.5">
                <PaymentStatusBadge status={order.payment_status} />
                <OrderStatusBadge status={order.order_status} />
              </div>
            </div>
          </div>
        ))}
        {orders.length === 0 && (
          <div className="rounded-lg border">
            <EmptyState filtered={Boolean(q || status)} />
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
            <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => navigate({ page: page - 1 })}>
              <ChevronLeftIcon />
              Previous
            </Button>
            <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => navigate({ page: page + 1 })}>
              Next
              <ChevronRightIcon />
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
              Processing. COD is the order total, or 0 for Paid (bKash).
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
