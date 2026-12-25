import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/stat-card"
import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"

import { purchaseFormOptions } from "../load-products"
import { PurchaseForm } from "../purchase-form"

export const metadata: Metadata = { title: "Add purchase" }

export default function NewPurchasePage() {
  return (
    <div className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader title="Add purchase" description="The stock changes when the products arrive, and the money when you pay." />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <NewPurchase />
      </Suspense>
    </div>
  )
}

async function NewPurchase() {
  return <PurchaseForm {...await purchaseFormOptions(await requireBusiness())} />
}
