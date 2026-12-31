import { ArrowLeftIcon, PencilIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { z } from "zod"

import { MessageList } from "@/components/message-list"
import { OrderStatusBadge, PaymentStatusBadge } from "@/components/status-badges"
import { buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"
import { suggestEmail } from "@/lib/email-check"
import { formatTaka, isOldOrder, orderEditable, orderItems, steadfastChanges, steadfastConsignmentUrl } from "@/lib/orders"
import { cn } from "@/lib/utils"

import { DeletedInShopify } from "../../dashboard/deleted-in-shopify"
import { RefundedInShopify } from "../../dashboard/refunded-in-shopify"
import { ReceiveReturn } from "../../inventory/returns/receive-return"
import { CustomerOrders } from "./customer-orders"
import { CustomerDialog } from "./customer-dialog"
import { OldOrderAmounts, OldOrderDelivery } from "./old-order"
import { Info } from "./info"
import { OrderAmounts } from "./order-amounts"
import { OrderControls } from "./order-controls"
import { OrderMoney } from "./order-money"
import { SteadfastNotice } from "./steadfast-notice"

export const metadata: Metadata = { title: "Order" }

export default function OrderPage({ params }: PageProps<"/orders/[id]">) {
  return (
    <div className="grid gap-4">
      <Link
        href="/orders"
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" />
        All orders
      </Link>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <OrderDetail params={params} />
      </Suspense>
    </div>
  )
}

const dateFmt = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "Asia/Dhaka",
})

async function OrderDetail({ params }: { params: PageProps<"/orders/[id]">["params"] }) {
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()

  const { supabase, business } = await requireBusiness()
  const [{ data: order }, { data: money }, { data: messages }] = await Promise.all([
    supabase.from("orders").select("*").eq("id", id).maybeSingle(),
    supabase.from("order_money").select("*").eq("order_id", id).maybeSingle(),
    supabase.from("messages").select("*").eq("order_id", id).order("created_at", { ascending: false }),
  ])
  if (!order) notFound()
  const { data: customer } = order.shopify_customer_id
    ? await supabase
        .from("customers")
        .select("id, name")
        .eq("business_id", business.id)
        .eq("shopify_customer_id", order.shopify_customer_id)
        .maybeSingle()
    : { data: null }

  const items = orderItems(order)
  const old = isOldOrder(order)
  const meantEmail = old ? null : suggestEmail(order.email)
  const changes = steadfastChanges(order)
  const company = { name: business.name, website: business.website ?? "", footer: business.invoice_footer ?? "" }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_340px] lg:items-start">
      <div className="grid gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-1 text-2xl font-semibold tracking-tight">{order.order_number}</h1>
          <PaymentStatusBadge status={order.payment_status} />
          <OrderStatusBadge status={order.order_status} />
        </div>
        <p className="-mt-2 text-sm text-muted-foreground">{dateFmt.format(new Date(order.shopify_created_at))}
          {order.source === "chat" && " · Chat order"}
          {order.source === "phone" && " · Phone order"}
          {order.source === "website" && " · Old website order, can only be looked at"}
          {order.source === "sheet" && " · Old order, can only be looked at"}
        </p>

        {Number(order.refund_asked) > 0 && ["pending", "hold", "processing"].includes(order.order_status) && (
          <RefundedInShopify orders={[order]} />
        )}
        {order.deleted_in_shopify_at && <DeletedInShopify orders={[order]} />}
        {changes.length > 0 && <SteadfastNotice orderId={order.id} changes={changes} consignmentId={order.steadfast_consignment_id} />}

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Customer</CardTitle>
            {!old && order.shopify_order_id !== null && <CustomerDialog key={order.updated_at} order={order} />}
          </CardHeader>
          <CardContent className="grid gap-3 text-sm sm:grid-cols-2">
            <Info label="Full name" value={order.customer_name} />
            <Info
              label="Phone number"
              value={
                order.phone ? (
                  <a href={`tel:${order.phone}`} className="font-mono underline-offset-4 hover:underline">
                    {order.phone}
                  </a>
                ) : null
              }
            />
            <Info
              label="Email"
              value={
                order.email ? (
                  <>
                    <a href={`mailto:${order.email}`} className="underline-offset-4 hover:underline">
                      {order.email}
                    </a>
                    {meantEmail && (
                      <p className="mt-0.5 text-xs text-amber-700">
                        This looks like a typing mistake. Did they mean {meantEmail}? Press Edit to correct it.
                      </p>
                    )}
                  </>
                ) : null
              }
              className="sm:col-span-2"
            />
            <Info label="Address" value={[order.address, order.city].filter(Boolean).join(", ")} className="sm:col-span-2" />
            {customer && (
              <Info
                label="Customer account"
                className="sm:col-span-2"
                value={
                  <Link href={`/customers/${customer.id}`} className="underline underline-offset-4">
                    {customer.name || "No name"}
                  </Link>
                }
              />
            )}
            {order.customer_note && <Info label="Customer note" value={order.customer_note} className="sm:col-span-2" />}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Items</CardTitle>
            {orderEditable(order) && order.shopify_order_id !== null && (
              <Link href={`/orders/${order.id}/edit`} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
                <PencilIcon />
                Edit
              </Link>
            )}
          </CardHeader>
          <CardContent className="grid gap-3 text-sm">
            {items.length === 0 && <p className="text-muted-foreground">{old ? "The products were not written down." : "No items."}</p>}
            {items.map((item, i) => (
              <div key={i} className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <p className="font-medium">{item.name}</p>
                  <p className="text-muted-foreground">
                    {item.quantity} ×{old && !item.unitPrice ? "" : ` ${formatTaka(item.unitPrice)}`}
                  </p>
                </div>
                {(!old || item.unitPrice > 0) && <p className="shrink-0 font-medium">{formatTaka(item.total)}</p>}
              </div>
            ))}
            {old ? <OldOrderAmounts order={order} /> : <OrderAmounts order={order} />}
          </CardContent>
        </Card>
        {!old && (
          <Card>
            <CardHeader>
              <CardTitle>Messages</CardTitle>
            </CardHeader>
            <CardContent>
              {messages?.length ? (
                <MessageList messages={messages} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  DakghorOS sent no email or SMS for this order. Shopify&apos;s own emails aren&apos;t listed here.
                </p>
              )}
            </CardContent>
          </Card>
        )}
        <CustomerOrders
          title="Other orders of this customer"
          customerId={order.shopify_customer_id}
          phone={order.phone}
          email={order.email}
          exceptId={order.id}
        />
      </div>

      {old ? (
        <OldOrderDelivery order={order} />
      ) : (
        <div className="grid gap-4">
          <OrderControls order={order} company={company} steadfastConnected={business.steadfast_connected} />

          {order.return_state === "waiting" && (
            <Card>
              <CardHeader>
                <CardTitle>Parcel coming back</CardTitle>
              </CardHeader>
              <CardContent className="grid justify-items-start gap-3 text-sm">
                <p className="text-muted-foreground">Its products go back into stock when you press Received.</p>
                <ReceiveReturn orderId={order.id} orderNumber={order.order_number} items={items} />
              </CardContent>
            </Card>
          )}

          {money && <OrderMoney money={money} />}

          <Card>
            <CardHeader>
              <CardTitle>Steadfast</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-3 text-sm">
              <Info
                label="Consignment ID"
                value={
                  order.steadfast_consignment_id ? (
                    <a
                      href={steadfastConsignmentUrl(order.steadfast_consignment_id)}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono underline underline-offset-4"
                    >
                      {order.steadfast_consignment_id}
                    </a>
                  ) : null
                }
              />
              <Info
                label="Tracking code"
                value={
                  order.steadfast_tracking_code ? (
                    <a
                      href={`https://steadfast.com.bd/t/${order.steadfast_tracking_code}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono underline underline-offset-4"
                    >
                      {order.steadfast_tracking_code}
                    </a>
                  ) : null
                }
              />
              <Info label="Steadfast status" value={order.steadfast_status?.replaceAll("_", " ")} />
              <Info
                label="Last checked"
                value={order.steadfast_checked_at ? dateFmt.format(new Date(order.steadfast_checked_at)) : null}
              />
              {order.returned_at && <Info label="Came back" value={dateFmt.format(new Date(order.returned_at))} />}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
