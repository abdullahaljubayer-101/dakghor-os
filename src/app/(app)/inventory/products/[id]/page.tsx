import { ExternalLinkIcon } from "lucide-react"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { z } from "zod"

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { getShopifyCredentials, requireBusiness } from "@/lib/dal"
import { getAccessToken } from "@/lib/integrations/shopify"
import { fetchPhotos } from "@/lib/integrations/shopify-products"
import { productName } from "@/lib/inventory"
import { orderItems } from "@/lib/orders"

import { MOVE_FIELDS, MoveList, type MoveRow } from "../../move-list"
import { StockBadge } from "../../stock-badge"
import { productFormOptions } from "../form-options"
import { ProductForm } from "../product-form"
import { StockCard } from "../stock-card"

export const metadata: Metadata = { title: "Product" }
export const maxDuration = 60

export default function ProductPage({ params }: PageProps<"/inventory/products/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
      <ProductDetail params={params} />
    </Suspense>
  )
}

async function ProductDetail({ params }: { params: PageProps<"/inventory/products/[id]">["params"] }) {
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const ctx = await requireBusiness()
  const { supabase, business } = ctx
  const { data: product } = await supabase.from("products").select("*").eq("business_id", business.id).eq("id", id).maybeSingle()
  if (!product) notFound()

  const [options, photos, { data: moves }, { data: open }, { data: numbers }] = await Promise.all([
    productFormOptions(ctx, product.status === "deleted" ? null : product.shopify_product_id),
    loadPhotos(),
    supabase.from("stock_moves").select(MOVE_FIELDS).eq("product_id", id).order("created_at", { ascending: false }).order("id").limit(50),
    supabase
      .from("orders")
      .select("items")
      .eq("business_id", business.id)
      .in("order_status", ["pending", "hold"])
      .contains("items", JSON.stringify([{ variantId: product.shopify_variant_id }]))
      .limit(1000),
    supabase.from("product_list").select("stock_state, sold, sold_30").eq("id", id).maybeSingle(),
  ])

  /** Straight from Shopify, because photos can only be changed by the ID they have there. */
  async function loadPhotos() {
    if (product!.status === "deleted") return []
    const creds = await getShopifyCredentials(ctx)
    return creds ? fetchPhotos(creds, await getAccessToken(creds), product!.shopify_product_id) : []
  }

  const waiting = (open ?? [])
    .flatMap((o) => orderItems(o))
    .filter((i) => i.variantId === product.shopify_variant_id)
    .reduce((t, i) => t + i.quantity, 0)
  const website = business.website ? business.website.replace(/\/$/, "") : null

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="mr-1 text-2xl font-semibold tracking-tight">{productName(product)}</h1>
          <StockBadge status={product.status} state={numbers?.stock_state ?? "ok"} />
        </div>
        <p className="mt-1 flex flex-wrap gap-x-4 text-sm text-muted-foreground">
          <span>
            {numbers?.sold ?? 0} sold, {numbers?.sold_30 ?? 0} in the last 30 days
          </span>
          {website && product.status === "active" && product.handle && (
            <a href={`${/^https?:/.test(website) ? "" : "https://"}${website}/products/${product.handle}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-4">
              See it on the website <ExternalLinkIcon className="size-3.5" />
            </a>
          )}
        </p>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        {product.status === "deleted" ? (
          <p className="rounded-xl border bg-background px-6 py-10 text-center text-sm text-muted-foreground">
            This product was deleted in Shopify, so it can&apos;t be changed. Its history stays here.
          </p>
        ) : (
          <ProductForm key={`${product.updated_at}|${options.collections.mine.join()}`} product={product} photos={photos} {...options} />
        )}
        <div className="grid gap-4">
          <StockCard key={product.stock} product={product} waiting={waiting} />
          <Card>
            <CardHeader>
              <CardTitle>Stock history</CardTitle>
            </CardHeader>
            <CardContent className="px-0">
              {moves?.length ? (
                <MoveList moves={moves as unknown as MoveRow[]} />
              ) : (
                <p className="px-4 text-sm text-muted-foreground">No changes yet.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
