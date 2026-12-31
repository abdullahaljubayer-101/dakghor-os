import { MailIcon, MessageSquareTextIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { PageHeader } from "@/components/stat-card"
import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"
import { AUDIENCES, STOP_HOST, type Audience } from "@/lib/marketing/content"

import { CampaignStatus } from "./campaign-status"
import { NewCampaign } from "./campaign-buttons"

export const metadata: Metadata = { title: "Marketing" }

export default function MarketingPage() {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <PageHeader
        title="Marketing"
        description="Offers and news for your customers, by email, SMS or both. Everyone can stop each one on its own."
        actions={<NewCampaign />}
      />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Campaigns />
      </Suspense>
    </div>
  )
}

const dateFmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" })

async function Campaigns() {
  const { supabase, business } = await requireBusiness()
  const { data: campaigns, error } = await supabase
    .from("campaigns")
    .select("id, name, status, audience, use_email, use_sms, scheduled_at, started_at, created_at, problem")
    .eq("business_id", business.id)
    .order("created_at", { ascending: false })
    .limit(100)
  if (error) throw new Error(error.message)
  const { data: results, error: resultsError } = await supabase
    .from("campaign_results")
    .select("campaign_id, sent, people, orders")
    .in("campaign_id", campaigns.map((c) => c.id))
  if (resultsError) throw new Error(resultsError.message)

  const missing = [
    !business.brevo_connected && "Marketing emails need Brevo.",
    !business.greenweb_connected && "Marketing SMS need Green Web.",
  ].filter(Boolean)

  return (
    <div className="grid gap-4">
      {missing.length > 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          {missing.join(" ")}{" "}
          <Link href="/settings?tab=integrations" className="font-medium underline underline-offset-4">
            Connect it in Settings
          </Link>{" "}
          to send a campaign. You can already write one.
        </p>
      )}
      {!STOP_HOST && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Marketing SMS can&apos;t be sent yet: the short web address for the stop link still has to be set up.
        </p>
      )}
      {campaigns.length === 0 ? (
        <p className="rounded-xl border bg-background px-6 py-14 text-center text-sm text-muted-foreground">
          No campaigns yet. Make one, and try it on yourself before your customers get it.
        </p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-xl border bg-background">
          {campaigns.map((c) => {
            const mine = results.filter((r) => r.campaign_id === c.id)
            const sum = (key: "sent" | "people" | "orders") => mine.reduce((n, r) => n + r[key], 0)
            const when = c.status === "scheduled" ? c.scheduled_at : (c.started_at ?? c.created_at)
            return (
              <li key={c.id}>
                <Link href={`/marketing/${c.id}`} className="flex items-start justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/40">
                  <span className="grid min-w-0 gap-0.5">
                    <span className="font-medium [overflow-wrap:anywhere]">{c.name}</span>
                    <span className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground">
                      {c.use_email && <MailIcon className="size-3.5" aria-label="Email" />}
                      {c.use_sms && <MessageSquareTextIcon className="size-3.5" aria-label="SMS" />}
                      {AUDIENCES[c.audience as Audience].label} · {when && dateFmt.format(new Date(when))}
                    </span>
                    {mine.length > 0 && (
                      <span className="text-sm text-muted-foreground">
                        {sum("sent").toLocaleString("en-US")} of {sum("people").toLocaleString("en-US")} sent, {sum("orders")} orders after it
                      </span>
                    )}
                    {c.problem && <span className="text-sm text-amber-800">{c.problem}</span>}
                  </span>
                  <CampaignStatus status={c.status} />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
