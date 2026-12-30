import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/stat-card"
import { Skeleton } from "@/components/ui/skeleton"
import { getShopifyCredentials, requireBusiness } from "@/lib/dal"
import { getAccessToken } from "@/lib/integrations/shopify"
import { fetchCollections } from "@/lib/integrations/shopify-collections"

import { AddCollection, CollectionsView } from "./collections-view"

export const metadata: Metadata = { title: "Collections" }
export const maxDuration = 60

export default function CollectionsPage() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Collections"
        description="The groups of products on your website, read live from Shopify."
        actions={<AddCollection />}
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Collections />
      </Suspense>
    </div>
  )
}

async function Collections() {
  const creds = await getShopifyCredentials(await requireBusiness())
  if (!creds) return <p className="rounded-xl border bg-background px-6 py-14 text-center text-sm text-muted-foreground">Connect Shopify in Settings to see your collections.</p>
  return <CollectionsView collections={await fetchCollections(creds, await getAccessToken(creds))} />
}
