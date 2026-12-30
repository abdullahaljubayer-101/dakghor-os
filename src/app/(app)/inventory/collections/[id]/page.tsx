import { ExternalLinkIcon } from "lucide-react"
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { getShopifyCredentials, requireBusiness } from "@/lib/dal"
import { getAccessToken } from "@/lib/integrations/shopify"
import { fetchCollection } from "@/lib/integrations/shopify-collections"
import { thumb } from "@/lib/inventory"

import { CollectionForm, CollectionProducts, DeleteCollection, type CollectionProduct } from "./collection-editor"

export const metadata: Metadata = { title: "Collection" }
export const maxDuration = 60

export default function CollectionPage({ params }: PageProps<"/inventory/collections/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
      <CollectionDetail params={params} />
    </Suspense>
  )
}

async function CollectionDetail({ params }: { params: PageProps<"/inventory/collections/[id]">["params"] }) {
  const id = Number((await params).id)
  if (!Number.isSafeInteger(id) || id <= 0) notFound()
  const ctx = await requireBusiness()
  const creds = await getShopifyCredentials(ctx)
  if (!creds) notFound()
  const [collection, products] = await Promise.all([fetchCollection(creds, await getAccessToken(creds), id), loadProducts()])
  if (!collection) notFound()

  /** Every product once, also those with more than one variant. */
  async function loadProducts() {
    const all = new Map<number, CollectionProduct>()
    for (let from = 0; ; from += 1000) {
      const { data, error } = await ctx.supabase
        .from("products")
        .select("id, shopify_product_id, title, image_url, stock, price, status")
        .eq("business_id", ctx.business.id)
        .neq("status", "deleted")
        .order("title")
        .order("id")
        .range(from, from + 999)
      if (error) throw new Error(error.message)
      for (const p of data) {
        const same = all.get(p.shopify_product_id)
        if (same) same.stock += p.stock
        else {
          all.set(p.shopify_product_id, {
            id: p.id,
            shopifyId: p.shopify_product_id,
            title: p.title,
            image: p.image_url && thumb(p.image_url),
            stock: p.stock,
            price: Number(p.price),
            status: p.status,
          })
        }
      }
      if (data.length < 1000) return all
    }
  }

  const website = ctx.business.website?.replace(/\/$/, "")
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{collection.title}</h1>
          <p className="mt-1 flex flex-wrap gap-x-4 text-sm text-muted-foreground">
            <span>
              {collection.products} product{collection.products === 1 ? "" : "s"}
            </span>
            {website && collection.online && (
              <a
                href={`${/^https?:/.test(website) ? "" : "https://"}${website}/collections/${collection.handle}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 underline underline-offset-4"
              >
                See it on the website <ExternalLinkIcon className="size-3.5" />
              </a>
            )}
          </p>
        </div>
        <DeleteCollection id={id} title={collection.title} />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <CollectionProducts collection={collection} products={[...products.values()]} />
        <CollectionForm key={`${collection.title}|${collection.sort}|${collection.online}|${collection.description}`} collection={collection} />
      </div>
    </div>
  )
}
