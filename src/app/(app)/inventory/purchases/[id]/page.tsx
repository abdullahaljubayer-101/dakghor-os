import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { z } from "zod"

import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"
import { formatDay } from "@/lib/finance"
import { loadFunds } from "@/lib/finance-data"

import { purchaseFormOptions } from "../load-products"
import { PurchaseView } from "./purchase-view"

export const metadata: Metadata = { title: "Purchase" }
export const maxDuration = 120

export default function PurchasePage({ params }: PageProps<"/inventory/purchases/[id]">) {
  return (
    <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
      <PurchaseDetail params={params} />
    </Suspense>
  )
}

async function PurchaseDetail({ params }: { params: PageProps<"/inventory/purchases/[id]">["params"] }) {
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const ctx = await requireBusiness()
  const { supabase, business } = ctx
  const [{ data: purchase }, { data: items, error }, { data: payments }, options, funds] = await Promise.all([
    supabase.from("purchase_list").select("*").eq("business_id", business.id).eq("id", id).maybeSingle(),
    supabase
      .from("purchase_items")
      .select("id, product_id, quantity, received, unit_cost, products(title, variant_title, image_url)")
      .eq("purchase_id", id)
      .order("id"),
    supabase.from("finance_entries").select("id, entry_date, amount, account_id, note").eq("purchase_id", id).order("entry_date"),
    purchaseFormOptions(ctx),
    loadFunds(),
  ])
  if (!purchase) notFound()
  if (error) throw new Error(error.message)

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{purchase.supplier}</h1>
        <p className="text-sm text-muted-foreground">
          Bought on {formatDay(purchase.purchased_on)}
          {purchase.note && ` · ${purchase.note}`}
        </p>
      </div>
      <PurchaseView
        purchase={purchase}
        items={items.map((i) => ({ ...i, product: i.products! }))}
        payments={(payments ?? []).map((p) => ({
          id: p.id,
          day: formatDay(p.entry_date),
          amount: p.amount,
          fund: funds.accounts.find((a) => a.id === p.account_id)?.name ?? "",
        }))}
        accounts={funds.accounts}
        startsOn={funds.settings?.starts_on ?? ""}
        options={options}
      />
    </div>
  )
}
