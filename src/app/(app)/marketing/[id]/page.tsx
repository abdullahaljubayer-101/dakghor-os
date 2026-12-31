import { ArrowLeftIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"
import { z } from "zod"

import { Skeleton } from "@/components/ui/skeleton"
import { getGreenWebToken, requireBusiness } from "@/lib/dal"
import { getSmsBalance } from "@/lib/integrations/greenweb"

import { CampaignButtons } from "../campaign-buttons"
import { CampaignStatus } from "../campaign-status"
import { CampaignEditor } from "./campaign-editor"
import { CampaignResults } from "./campaign-results"

export const metadata: Metadata = { title: "Campaign" }
// Sending starts right after the button, so it gets the time for it.
export const maxDuration = 300

export default function CampaignPage({ params }: PageProps<"/marketing/[id]">) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      <Link href="/marketing" className="flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground">
        <ArrowLeftIcon className="size-4" />
        All campaigns
      </Link>
      <Suspense fallback={<Skeleton className="h-96 w-full" />}>
        <Campaign params={params} />
      </Suspense>
    </div>
  )
}

async function Campaign({ params }: { params: PageProps<"/marketing/[id]">["params"] }) {
  const { id } = await params
  if (!z.uuid().safeParse(id).success) notFound()
  const ctx = await requireBusiness()
  const { supabase, business, user } = ctx
  const { data: campaign, error } = await supabase.from("campaigns").select("*").eq("business_id", business.id).eq("id", id).maybeSingle()
  if (error) throw new Error(error.message)
  if (!campaign) notFound()

  const header = (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">{campaign.name}</h1>
        <CampaignStatus status={campaign.status} />
      </div>
      <CampaignButtons id={campaign.id} status={campaign.status} />
    </div>
  )
  const shop = { name: business.name, website: business.website ?? "", logoUrl: business.logo_url }
  if (campaign.status !== "draft") {
    return (
      <>
        {header}
        <CampaignResults campaign={campaign} shop={shop} />
      </>
    )
  }

  const token = business.greenweb_connected ? await getGreenWebToken(ctx) : null
  const [{ data: reach, error: reachError }, { data: products, error: productsError }, balance] = await Promise.all([
    supabase.rpc("marketing_reach", { business: business.id }),
    supabase
      .from("products")
      .select("title, handle, price, image_url")
      .eq("business_id", business.id)
      .ilike("status", "active")
      .gt("stock", 0)
      .not("handle", "is", null)
      .order("shopify_created_at", { ascending: false })
      .limit(1000),
    // Without the balance the page still works.
    token ? getSmsBalance(token).then((b) => b.balance).catch(() => null) : null,
  ])
  if (reachError || productsError) throw new Error((reachError ?? productsError)!.message)

  return (
    <>
      {header}
      <CampaignEditor
        campaign={campaign}
        shop={shop}
        reach={reach}
        products={[...new Map(products.map((p) => [p.handle, p])).values()]}
        balance={balance}
        emailReady={business.brevo_connected}
        smsReady={business.greenweb_connected}
        testEmail={business.order_email_from && business.resend_connected ? (user.email ?? "") : null}
      />
    </>
  )
}
