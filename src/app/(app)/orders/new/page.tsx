import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/stat-card"
import { Skeleton } from "@/components/ui/skeleton"
import { getShopifyCredentials, requireBusiness } from "@/lib/dal"
import { getAccessToken } from "@/lib/integrations/shopify"
import { fetchCheckout } from "@/lib/integrations/shopify-checkouts"

import { loadCodes } from "../load-codes"
import { loadSellProducts } from "../load-products"
import { NewOrderForm } from "./new-order-form"

export const metadata: Metadata = { title: "New order" }
export const maxDuration = 60

export default function NewOrderPage({ searchParams }: PageProps<"/orders/new">) {
  return (
    <div className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader title="New order" description="For orders from chat or a phone call. It is also made in Shopify." />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <NewOrder searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

async function NewOrder({ searchParams }: { searchParams: PageProps<"/orders/new">["searchParams"] }) {
  const cartId = Number((await searchParams).cart)
  const ctx = await requireBusiness()
  // Not waited for: Shopify can be slow, and the form is usable before the codes are in.
  const codes = loadCodes(ctx)
  const [products, cart] = await Promise.all([loadSellProducts(ctx), cartId > 0 && Number.isSafeInteger(cartId) ? loadCart(cartId) : null])
  return <NewOrderForm key={cart?.id ?? "blank"} products={products} codes={codes} cart={cart} />

  /** An abandoned cart to fill the form with. A code that ended since then is left out. */
  async function loadCart(id: number) {
    const creds = await getShopifyCredentials(ctx)
    const found = creds && (await fetchCheckout(creds, await getAccessToken(creds), id))
    if (!found) return null
    const { codes: known } = await codes
    const code = found.codes.find((c) => known.some((k) => k.status === "active" && k.code.toLowerCase() === c.toLowerCase()))
    return { ...found, code: known.find((k) => k.code.toLowerCase() === code?.toLowerCase())?.code ?? null }
  }
}
