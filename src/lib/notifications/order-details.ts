import type { OrderRow } from "@/lib/database.types"
import { courierCodAmount, fullAddress } from "@/lib/orders"

import type { Channel, Details } from "./events"

const NAME_MAX = 40

/** Fills the details with a real order. A detail that the order doesn't have stays empty. */
export function orderDetails(order: OrderRow, shop: string, channel: Channel): Details {
  const sms = channel === "sms"
  const money = (n: number) => (sms ? "৳" : "Tk ") + n.toLocaleString("en-US", { maximumFractionDigits: 2 })
  const some = (n: number) => (n > 0 ? money(n) : "")
  const total = Number(order.total_amount)
  // The customer types the name, so it's kept to one short line.
  const name = order.customer_name.replace(/\s+/g, " ").trim().slice(0, NAME_MAX).trim()
  return {
    name: name || (sms ? "গ্রাহক" : "there"),
    order: order.order_number,
    // Nobody pays for a Tk 0 order (a gift or a replacement), and "paid" reads better than a total of 0.
    total: total > 0 ? money(total) : sms ? "পরিশোধিত" : "Paid",
    to_pay: some(courierCodAmount(order)),
    paid: some(Number(order.bkash_paid)),
    address: fullAddress(order),
    phone: order.phone,
    tracking: "",
    refund: "",
    coupon: "",
    shop,
  }
}
