import { ArrowLeftIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { Suspense } from "react"
import { z } from "zod"

import { Skeleton } from "@/components/ui/skeleton"
import { getShopifyCredentials, requireBusiness } from "@/lib/dal"
import { getAccessToken, ShopifyError } from "@/lib/integrations/shopify"
import { fetchEditableOrder } from "@/lib/integrations/shopify-orders"
import { deliveryOption, orderEditable } from "@/lib/orders"

import { loadSellProducts } from "../../load-products"
import { EditForm } from "./edit-form"

export const metadata: Metadata = { title: "Edit order" }
export const maxDuration = 60

export default function EditOrderPage({ params }: PageProps<"/orders/[id]/edit">) {
  return (
    <div className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-4">
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <EditOrder params={params} />
      </Suspense>
    </div>
  )
}

async function EditOrder({ params }: { params: PageProps<"/orders/[id]/edit">["params"] }) {
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const ctx = await requireBusiness()
  const { data: order } = await ctx.supabase.from("orders").select("*").eq("business_id", ctx.business.id).eq("id", id).maybeSingle()
  if (!order || order.shopify_order_id === null) notFound()
  if (!orderEditable(order)) redirect(`/orders/${id}`)

  const back = (
    <Link href={`/orders/${id}`} className="flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground">
      <ArrowLeftIcon className="size-4" />
      {order.order_number}
    </Link>
  )
  const creds = await getShopifyCredentials(ctx)
  if (!creds) return <>{back}<p className="text-sm">Connect Shopify in Settings first: orders are also changed there.</p></>
  // The products come from Shopify as they are now, so an order changed there can still be edited here.
  const [products, live] = await Promise.all([
    loadSellProducts(ctx),
    getAccessToken(creds)
      .then((token) => fetchEditableOrder(creds, token, order.shopify_order_id!))
      .catch((e: unknown) => (e instanceof ShopifyError ? e.message : Promise.reject(e))),
  ])
  if (typeof live === "string") return <>{back}<p role="alert" className="text-sm text-destructive">Shopify: {live}</p></>

  return (
    <>
      {back}
      <h1 className="text-2xl font-semibold tracking-tight">Edit {order.order_number}</h1>
      <EditForm
        key={order.updated_at}
        orderId={order.id}
        live={live}
        products={products}
        delivery={deliveryOption(order).title}
        discount={Number(order.discount)}
        bkashPaid={Number(order.bkash_paid)}
        booked={order.order_status === "processing"}
        hasEmail={Boolean(order.email)}
      />
    </>
  )
}
