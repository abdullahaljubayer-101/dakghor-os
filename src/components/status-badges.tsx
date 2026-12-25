import type { OrderStatus, PaymentStatus } from "@/lib/database.types"
import { orderLabel, paymentLabel } from "@/lib/orders"
import { cn } from "@/lib/utils"

const ORDER_STYLES: Record<OrderStatus, string> = {
  pending: "bg-amber-50 text-amber-700 ring-amber-600/20",
  hold: "bg-orange-50 text-orange-700 ring-orange-600/20",
  processing: "bg-sky-50 text-sky-700 ring-sky-600/20",
  complete: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  cancelled: "bg-zinc-100 text-zinc-600 ring-zinc-500/20",
}

const PAYMENT_STYLES: Record<PaymentStatus, string> = {
  unpaid: "bg-rose-50 text-rose-700 ring-rose-600/20",
  paid_bkash: "bg-pink-50 text-pink-700 ring-pink-600/20",
  paid_cod: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  voided: "bg-zinc-100 text-zinc-600 ring-zinc-500/20",
  refunded: "bg-violet-50 text-violet-700 ring-violet-600/20",
  partially_refunded: "bg-violet-50 text-violet-700 ring-violet-600/20",
  delivery_paid: "bg-sky-50 text-sky-700 ring-sky-600/20",
}

const base = "inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset"

export function OrderStatusBadge({ status }: { status: OrderStatus }) {
  return <span className={cn(base, ORDER_STYLES[status])}>{orderLabel(status)}</span>
}

export function PaymentStatusBadge({ status }: { status: PaymentStatus }) {
  return <span className={cn(base, PAYMENT_STYLES[status])}>{paymentLabel(status)}</span>
}
