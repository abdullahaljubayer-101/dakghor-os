import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/stat-card"
import { Skeleton } from "@/components/ui/skeleton"
import { getShopifyCredentials, requireBusiness } from "@/lib/dal"
import { getAccessToken } from "@/lib/integrations/shopify"
import { fetchCollectionNames } from "@/lib/integrations/shopify-collections"
import { fetchDiscounts } from "@/lib/integrations/shopify-discounts"

import { DiscountsView } from "./discounts-view"

export const metadata: Metadata = { title: "Discounts" }
export const maxDuration = 60

export default function DiscountsPage() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader title="Discounts" description="Your discount codes and automatic discounts, read live from Shopify." />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Discounts />
      </Suspense>
    </div>
  )
}

async function Discounts() {
  const creds = await getShopifyCredentials(await requireBusiness())
  if (!creds) return <p className="rounded-xl border bg-background px-6 py-14 text-center text-sm text-muted-foreground">Connect Shopify in Settings to see your discounts.</p>
  const token = await getAccessToken(creds)
  const [discounts, { all }] = await Promise.all([fetchDiscounts(creds, token), fetchCollectionNames(creds, token, null)])
  return <DiscountsView discounts={discounts} collections={all} store={creds.storeDomain.replace(".myshopify.com", "")} />
}
