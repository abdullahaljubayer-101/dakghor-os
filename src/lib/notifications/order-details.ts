import type { OrderEventRow, OrderRow } from "@/lib/database.types"
import { courierCodAmount, fullAddress } from "@/lib/orders"

import type { Channel, Details } from "./events"

const NAME_MAX = 40

/**
 * Fills the details with a real order. A detail that the order doesn't have stays empty. `about` is what happened to
 * it: a payment message says what just came in, and not everything that was ever paid.
 */
export function orderDetails(
  order: OrderRow,
  shop: string,
  channel: Channel,
  about?: Pick<OrderEventRow, "event" | "amount"> | null,
): Details {
  const sms = channel === "sms"
  const money = (n: number) => (sms ? "৳" : "Tk ") + n.toLocaleString("en-US", { maximumFractionDigits: 2 })
  const some = (n: number) => (n > 0 ? money(n) : "")
  const total = Number(order.total_amount)
  const amount = Number(about?.amount ?? 0)
  const cameIn = about?.event === "payment_received"
  // The customer types the name, so it's kept to one short line.
  const name = order.customer_name.replace(/\s+/g, " ").trim().slice(0, NAME_MAX).trim()
  return {
    name: name || (sms ? "গ্রাহক" : "there"),
    order: order.order_number,
    // Nobody pays for a Tk 0 order (a gift or a replacement), and "paid" reads better than a total of 0.
    total: total > 0 ? money(total) : sms ? "পরিশোধিত" : "Paid",
    to_pay: some(courierCodAmount(order)),
    paid: some(cameIn ? amount : Number(order.bkash_paid)),
    address: fullAddress(order),
    phone: order.phone,
    tracking: order.steadfast_tracking_code ? `https://steadfast.com.bd/t/${encodeURIComponent(order.steadfast_tracking_code)}` : "",
    refund: some(cameIn ? 0 : amount),
    shop,
  }
}
