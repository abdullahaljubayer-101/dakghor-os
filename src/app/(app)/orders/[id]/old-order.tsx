import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import type { OrderRow } from "@/lib/database.types"
import { formatTaka, orderHistory, orderItems } from "@/lib/orders"

import { Row } from "../order-price"
import { Info } from "./info"

const round = (n: number) => Math.round(n * 100) / 100

/** What an old order came to. Prices are only shown when they were written down and add up to the total. */
export function OldOrderAmounts({ order }: { order: OrderRow }) {
  const items = orderItems(order)
  const products = round(items.reduce((t, i) => t + i.quantity * i.unitPrice, 0))
  const codeOff = round(products - items.reduce((t, i) => t + i.total, 0))
  const delivery = Number(order.delivery_charge)
  const discount = Number(order.discount)
  const total = Number(order.total_amount)
  const paid = Number(order.bkash_paid)
  const complete = products > 0 && Math.abs(products - codeOff - discount + delivery - total) <= 1

  return (
    <dl className="mt-1 grid gap-1.5 border-t pt-3">
      {complete && (
        <>
          <Row label="Products" value={formatTaka(products)} />
          {codeOff > 0 && <Row label="Discount code" value={`− ${formatTaka(codeOff)}`} />}
          <Row label={order.shipping_title ? `Delivery (${order.shipping_title})` : "Delivery"} value={delivery ? formatTaka(delivery) : "Free"} />
          {discount > 0 && <Row label="Discount" value={`− ${formatTaka(discount)}`} />}
        </>
      )}
      {orderHistory(order).estimated && (
        <p className="text-xs text-muted-foreground">The prices were not written down. They were worked out from the total.</p>
      )}
      <Row label="Order total" value={formatTaka(total)} strong />
      {paid > 0 && <Row label="Paid before delivery" value={formatTaka(paid)} />}
    </dl>
  )
}

const dateFmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "Asia/Dhaka" })

/** How an old order was delivered, as the courier's own records say. */
export function OldOrderDelivery({ order }: { order: OrderRow }) {
  const h = orderHistory(order)
  return (
    <Card>
      <CardHeader>
        <CardTitle>{h.courier ?? "Delivery"}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <Info label="Status" value={h.status} />
        {h.number && <Info label="Old order number" value={h.number} />}
        {h.consignment && <Info label="Consignment ID" value={<span className="font-mono">{h.consignment}</span>} />}
        {order.delivered_at && <Info label="Delivered" value={dateFmt.format(new Date(order.delivered_at))} />}
        {h.collected !== undefined && <Info label="Collected by the rider" value={formatTaka(h.collected)} />}
        {h.fee !== undefined && <Info label="Courier fee" value={formatTaka(h.fee)} />}
        {h.website && <Info label="Number on the old website" value={h.website} />}
        {Boolean(h.cancelledParcels) && <Info label="Parcels cancelled before this one" value={h.cancelledParcels} />}
      </CardContent>
    </Card>
  )
}
