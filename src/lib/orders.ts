import type { Json, OrderRow, OrderStatus, PaymentStatus } from "@/lib/database.types"

export const PAYMENT_STATUSES: { value: PaymentStatus; label: string }[] = [
  { value: "unpaid", label: "Unpaid" },
  { value: "paid_bkash", label: "Paid (bKash)" },
  { value: "paid_cod", label: "Paid (COD)" },
  { value: "voided", label: "Voided" },
  { value: "refunded", label: "Refunded" },
  { value: "partially_refunded", label: "Partially refunded" },
  { value: "delivery_paid", label: "Delivery paid" },
]

/**
 * What you can pick by hand. Voided / Refunded cancel the order; Partially refunded only comes from Shopify, and
 * Delivery paid from a refused parcel whose delivery charge was paid by bKash.
 */
export const SETTABLE_PAYMENT_STATUSES = PAYMENT_STATUSES.filter(
  (s) => s.value !== "partially_refunded" && s.value !== "delivery_paid",
)

export const isPaid = (v: PaymentStatus) => v === "paid_bkash" || v === "paid_cod"

export const ORDER_STATUSES: { value: OrderStatus; label: string }[] = [
  { value: "pending", label: "Pending" },
  { value: "hold", label: "Hold" },
  { value: "processing", label: "Processing" },
  { value: "complete", label: "Complete" },
  { value: "cancelled", label: "Cancelled" },
]

export const paymentLabel = (v: PaymentStatus) => PAYMENT_STATUSES.find((s) => s.value === v)?.label ?? v
export const orderLabel = (v: OrderStatus) => ORDER_STATUSES.find((s) => s.value === v)?.label ?? v

export const isPaymentStatus = (v: unknown): v is PaymentStatus =>
  PAYMENT_STATUSES.some((s) => s.value === v)
export const isOrderStatus = (v: unknown): v is OrderStatus => ORDER_STATUSES.some((s) => s.value === v)

export interface OrderItem {
  name: string
  /** The Shopify product variant; null when the product was deleted there. */
  variantId?: number | null
  quantity: number
  unitPrice: number
  total: number
}

export function orderItems(order: Pick<OrderRow, "items">): OrderItem[] {
  return Array.isArray(order.items) ? (order.items as unknown as OrderItem[]) : []
}

/**
 * Bangladeshi mobile numbers in Steadfast's format: 11 digits starting 01. Accepts the ways customers type them:
 * with 880 / +880 / 00880, with an extra 0 after the country code (+88001...), without the first 0, with spaces
 * or dashes, and in Bangla digits. Returns null if it can't be made valid.
 */
export function normalizeBdPhone(raw: string | null | undefined): string | null {
  const digits = (raw ?? "").replace(/[০-৯]/g, (d) => String(d.charCodeAt(0) - 0x09e6)).replace(/\D/g, "")
  const match = /^(?:0*880)?0*(1\d{9})$/.exec(digits)
  return match ? `0${match[1]}` : null
}

export const FREE_DELIVERY = "Free Delivery"

/** Lumpy Bumpy's delivery options, same as in Shopify. Free Delivery is what Shopify gives orders of Tk 1000+. */
export const DELIVERY_OPTIONS = [
  { title: "Inside Dhaka", charge: 60 },
  { title: "Sub Area of Dhaka", charge: 100 },
  { title: "Outside Dhaka", charge: 120 },
  { title: FREE_DELIVERY, charge: 0 },
] as const

/**
 * Which of the options an order has. Shopify's names change ("Inside Dhaka (1-2 days)", "Dhaka Sub Area - Savar..."),
 * so this goes by what the name says, then by the charge.
 */
export function deliveryOption(order: Pick<OrderRow, "shipping_title" | "delivery_charge">) {
  const title = (order.shipping_title ?? "").toLowerCase()
  const byName = title.includes("sub area")
    ? DELIVERY_OPTIONS[1]
    : title.startsWith("inside")
      ? DELIVERY_OPTIONS[0]
      : title.startsWith("outside")
        ? DELIVERY_OPTIONS[2]
        : null
  const charge = Number(order.delivery_charge)
  if (byName && byName.charge === charge) return byName
  return DELIVERY_OPTIONS.find((o) => o.charge === charge) ?? byName ?? DELIVERY_OPTIONS[0]
}

/** Items after Shopify's own discounts: the total without delivery and without your discount. */
export function itemsSubtotal(order: Pick<OrderRow, "total_amount" | "delivery_charge" | "discount">): number {
  return Number(order.total_amount) - Number(order.delivery_charge) + Number(order.discount)
}

/** Products, price and customer details can change until the parcel is delivered or cancelled. */
export function orderEditable(order: Pick<OrderRow, "order_status" | "payment_status" | "total_amount">): boolean {
  if (!["pending", "hold", "processing"].includes(order.order_status)) return false
  // Shopify calls a Tk 0 (PR) order paid, but nobody paid anything for it.
  return ["unpaid", "paid_bkash"].includes(order.payment_status) || Number(order.total_amount) === 0
}

/** What Steadfast needs to know about a parcel. Saved when it's booked, because Steadfast can't be updated from here. */
export interface Booked {
  name: string
  phone: string
  address: string
  cod: number
  /** The products, as written in the note for the rider. Missing on parcels booked before this was saved. */
  note?: string
}

export const fullAddress = (o: Pick<OrderRow, "address" | "city">) => [o.address, o.city].filter((s) => s.trim()).join(", ")

export function bookingDetails(
  order: CourierCodFields & Pick<OrderRow, "customer_name" | "phone" | "address" | "city" | "items">,
): Booked {
  return {
    name: order.customer_name,
    phone: order.phone,
    address: fullAddress(order),
    cod: courierCodAmount(order),
    note: itemsNote(orderItems(order)).slice(0, 480),
  }
}

/** Remembers what Steadfast was told, right before a booked order changes for the first time. */
export function keepBooked(order: OrderRow): { booked?: Json } {
  const known = order.booked as unknown as Booked | null
  if (order.order_status !== "processing" || known?.note !== undefined) return {}
  return { booked: { ...bookingDetails(order), ...known } as unknown as Json }
}

const oneLine = (note = "") => note.replaceAll("\n", ", ")

/** What changed since the parcel was booked, so it has to be changed in Steadfast by hand too. */
export function steadfastChanges(order: OrderRow): { label: string; from: string; to: string }[] {
  if (order.order_status !== "processing" || !order.booked) return []
  const was = order.booked as unknown as Booked
  const now = bookingDetails(order)
  return [
    { label: "COD", from: formatTaka(was.cod), to: formatTaka(now.cod) },
    { label: "Name", from: was.name, to: now.name },
    { label: "Phone", from: was.phone, to: now.phone },
    { label: "Address", from: was.address, to: now.address },
    { label: "Note", from: oneLine(was.note ?? now.note), to: oneLine(now.note) },
  ].filter((c) => c.from !== c.to)
}

/** The parcel has left (or was booked to), so its products aren't on the shelf any more. */
export const wasSent = (
  order: Pick<OrderRow, "order_status" | "sent_to_steadfast_at" | "steadfast_consignment_id">,
): boolean =>
  Boolean(order.sent_to_steadfast_at || order.steadfast_consignment_id) ||
  order.order_status === "processing" ||
  order.order_status === "complete"

/** What the delivery costs without free delivery: from Shopify, or by the address when Shopify didn't say. */
export function usualDelivery(order: Pick<OrderRow, "delivery_charge" | "usual_delivery" | "address" | "city">): number {
  const known = Number(order.delivery_charge) || Number(order.usual_delivery)
  if (known) return known
  const where = `${order.city} ${order.address}`
  const [inside, sub, outside] = DELIVERY_OPTIONS
  if (/savar|ashulia|gazipur|narayanganj|keraniganj|tongi/i.test(where)) return sub.charge
  return /dhaka|uttara|mirpur|gulshan|banani|dhanmondi|mohammadpur|badda|\b1[23]\d\d\b/i.test(where) ? inside.charge : outside.charge
}

/**
 * The customer pays for the delivery of a parcel they refuse, also when it was going to be free: what stays here of
 * the money they sent by bKash.
 */
export const deliveryKept = (
  order: Pick<
    OrderRow,
    | "bkash_paid"
    | "delivery_charge"
    | "usual_delivery"
    | "address"
    | "city"
    | "order_status"
    | "sent_to_steadfast_at"
    | "steadfast_consignment_id"
  >,
): number => (wasSent(order) ? Math.min(Number(order.bkash_paid), usualDelivery(order)) : 0)

/** What the rider collects: the total less what already came in by bKash, and 0 once it's paid. */
export function codAmount(order: Pick<OrderRow, "payment_status" | "total_amount" | "bkash_paid">): number {
  return order.payment_status === "unpaid" ? Math.max(0, Number(order.total_amount) - Number(order.bkash_paid)) : 0
}

/** True when the order got any discount: from Shopify (codes, automatic, free delivery) or given in DakghorOS. */
export function hasDiscount(
  order: Pick<OrderRow, "discount" | "shopify_discount" | "shipping_title">,
): boolean {
  return Number(order.discount) > 0 || Number(order.shopify_discount) > 0 || /^free/i.test(order.shipping_title ?? "")
}

/** Rounds up to the next multiple of 5 (432 → 435, 1588.8 → 1590, 1250 stays 1250). */
export function roundUpTo5(amount: number): number {
  // Work in paisa so float noise (e.g. 1588.8000000001) can't push an exact multiple up a step.
  const paisa = Math.round(amount * 100)
  return (Math.ceil(paisa / 500) * 500) / 100
}

/**
 * What the courier collects (Steadfast COD, and the printed sticker): the COD, rounded up to a multiple of 5
 * when the order had a discount. DakghorOS and Shopify keep the exact total.
 */
export function courierCodAmount(order: CourierCodFields): number {
  const cod = codAmount(order)
  return cod > 0 && hasDiscount(order) ? roundUpTo5(cod) : cod
}

type CourierCodFields = Pick<
  OrderRow,
  "payment_status" | "total_amount" | "bkash_paid" | "discount" | "shopify_discount" | "shipping_title"
>

/** The parcel's page in the Steadfast merchant panel. */
export const steadfastConsignmentUrl = (id: number) => `https://steadfast.com.bd/user/consignment/${id}`

const money = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2))

/** One line per product, e.g. "Capybara K410 x1 - 300/=" (the price is the line total). */
export function itemsNote(items: OrderItem[]): string {
  return items.map((i) => `${i.name} x${i.quantity} - ${money(i.total)}/=`).join("\n")
}

export const formatTaka = (n: number) => "Tk " + Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 })

/**
 * Steadfast delivery status -> our order status. Delivered -> Complete; Cancelled, Partially Delivered or Unknown
 * -> Cancelled ("unknown" is what Steadfast reports for a parcel cancelled before approval: it gets deleted).
 * Everything else, including the "..._approval_pending" statuses, waits as Processing.
 */
export function orderStatusFromSteadfast(deliveryStatus: string): OrderStatus {
  if (deliveryStatus === "delivered") return "complete"
  if (["cancelled", "partial_delivered", "unknown"].includes(deliveryStatus)) return "cancelled"
  return "processing"
}

/** Orders handled in DakghorOS itself. History (the old website and the sheets) is kept apart from these. */
export const LIVE_SOURCES = ["shopify", "chat", "phone"]
export const OLD_SOURCES = ["website", "sheet"]
/** Old orders can only be looked at. */
export const isOldOrder = (order: Pick<OrderRow, "source">) => OLD_SOURCES.includes(order.source)

/** What the courier and the old website knew about an old order. */
export interface OrderHistory {
  courier?: string
  consignment?: string
  status?: string
  collected?: number
  fee?: number
  /** Its number before it went into Shopify and got a new one there. */
  number?: string
  /** Its products or their prices weren't written down, so they were worked out from the total. */
  estimated?: boolean
  /** The order's number on the old website, when that was a different one. */
  website?: string
  /** Parcels booked for this order that were cancelled before the one that was sent. */
  cancelledParcels?: number
}

export const orderHistory = (order: Pick<OrderRow, "history">): OrderHistory => (order.history ?? {}) as unknown as OrderHistory
