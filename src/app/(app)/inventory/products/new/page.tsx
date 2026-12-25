import type { Metadata } from "next"
import { Suspense } from "react"

import { PageHeader } from "@/components/stat-card"
import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"

import { productFormOptions } from "../form-options"
import { ProductForm } from "../product-form"

export const metadata: Metadata = { title: "Add product" }
export const maxDuration = 60

export default function NewProductPage() {
  return (
    <div className="grid max-w-3xl grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader title="Add product" description="It's added to Shopify and shown on your website." />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <NewProduct />
      </Suspense>
    </div>
  )
}

async function NewProduct() {
  return <ProductForm product={null} photos={[]} {...await productFormOptions(await requireBusiness())} />
}
