import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/stat-card"
import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"

import { loadCodes } from "../load-codes"
import { loadSellProducts } from "../load-products"
import { NewOrderForm } from "./new-order-form"

export const metadata: Metadata = { title: "New order" }
export const maxDuration = 60

export default function NewOrderPage() {
  return (
    <div className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader title="New order" description="For orders from chat or a phone call. It is also made in Shopify." />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <NewOrder />
      </Suspense>
    </div>
  )
}

async function NewOrder() {
  const ctx = await requireBusiness()
  // Not waited for: Shopify can be slow, and the form is usable before the codes are in.
  const codes = loadCodes(ctx)
  return <NewOrderForm products={await loadSellProducts(ctx)} codes={codes} />
}
