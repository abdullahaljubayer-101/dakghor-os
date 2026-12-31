import { MailIcon, MessageSquareTextIcon } from "lucide-react"

import { StatCard } from "@/components/stat-card"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { requireBusiness } from "@/lib/dal"
import type { CampaignResultRow, CampaignRow } from "@/lib/database.types"
import { AUDIENCES, renderCampaignEmail, renderCampaignSms, SAMPLE_TOKEN, type Audience } from "@/lib/marketing/content"
import type { EmailShop } from "@/lib/notifications/render"
import { formatTaka } from "@/lib/orders"

import { EmailFrame, SmsBubble } from "./previews"

const dateFmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" })
const RESULT: Record<string, string> = {
  queued: "Waiting",
  sending: "Being sent",
  sent: "Sent",
  delivered: "Arrived",
  failed: "Not sent",
  bounced: "Bounced",
  complained: "Marked as spam",
  skipped: "Skipped",
}

/** What was sent, to how many people, and what came of it. */
export async function CampaignResults({ campaign, shop }: { campaign: CampaignRow; shop: EmailShop }) {
  const { supabase } = await requireBusiness()
  const [{ data: results, error }, { data: people, error: peopleError }] = await Promise.all([
    supabase.from("campaign_results").select("*").eq("campaign_id", campaign.id).order("channel"),
    supabase
      .from("campaign_recipients")
      .select("id, channel, contact, name, status, error, opened_at, clicked_at, stopped_at")
      .eq("campaign_id", campaign.id)
      .order("position")
      .limit(200),
  ])
  if (error || peopleError) throw new Error((error ?? peopleError)!.message)
  const total = results.reduce((n, r) => n + r.people, 0)
  const email = renderCampaignEmail(campaign, shop, { name: "Nusrat Jahan", stop: "#" })

  return (
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">
        {AUDIENCES[campaign.audience as Audience].label}
        {campaign.status === "scheduled" && campaign.scheduled_at && `, goes out on ${dateFmt.format(new Date(campaign.scheduled_at))}`}
        {campaign.started_at && `, started on ${dateFmt.format(new Date(campaign.started_at))}`}
        {campaign.finished_at && `, finished on ${dateFmt.format(new Date(campaign.finished_at))}`}.
      </p>
      {campaign.problem && <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">{campaign.problem}</p>}
      {results.map((r) => (
        <Channel key={r.channel} result={r} sending={campaign.status === "sending"} />
      ))}
      {campaign.status === "done" && total === 0 && (
        <p className="rounded-xl border bg-background px-6 py-10 text-center text-sm text-muted-foreground">Nobody was left to send it to.</p>
      )}
      {people.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>People{total > people.length ? ` (first ${people.length} of ${total.toLocaleString("en-US")})` : ""}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="max-h-96 divide-y overflow-y-auto text-sm">
              {people.map((p) => {
                const Icon = p.channel === "email" ? MailIcon : MessageSquareTextIcon
                return (
                  <li key={p.id} className="flex items-start justify-between gap-3 py-2">
                    <span className="flex min-w-0 items-start gap-2">
                      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label={p.channel === "email" ? "Email" : "SMS"} />
                      <span className="min-w-0 [overflow-wrap:anywhere]">
                        {p.name && <span className="font-medium">{p.name} </span>}
                        <span className="text-muted-foreground">{p.contact}</span>
                        {p.error && <span className="block text-xs text-destructive">{p.error}</span>}
                      </span>
                    </span>
                    <span className="shrink-0 text-muted-foreground">
                      {p.stopped_at ? "Said stop" : p.clicked_at ? "Clicked" : p.opened_at ? "Opened" : (RESULT[p.status] ?? p.status)}
                    </span>
                  </li>
                )
              })}
            </ul>
          </CardContent>
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        {campaign.use_email && <EmailFrame subject={email.subject} html={email.html} />}
        {campaign.use_sms && (
          <SmsBubble text={renderCampaignSms(campaign.sms_body, { name: "Nusrat Jahan", token: SAMPLE_TOKEN }, shop.name)} />
        )}
      </div>
    </div>
  )
}

const share = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}% of those sent` : "None sent yet")

function Channel({ result: r, sending }: { result: CampaignResultRow; sending: boolean }) {
  const isEmail = r.channel === "email"
  const waiting = r.waiting
    ? `${r.waiting.toLocaleString("en-US")} waiting${sending ? (isEmail ? ", up to 300 go out each day" : ", sent from 9 AM to 8 PM") : ""}`
    : r.failed
      ? `${r.failed} not delivered`
      : "Nobody is waiting"
  return (
    <section className="grid gap-2">
      <h2 className="font-medium">{isEmail ? "Email" : "SMS"}</h2>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Sent" value={`${r.sent.toLocaleString("en-US")} of ${r.people.toLocaleString("en-US")}`} note={waiting} />
        {isEmail && <StatCard label="Opened" value={r.opened} note={share(r.opened, r.sent)} />}
        {isEmail && <StatCard label="Clicked" value={r.clicked} note={share(r.clicked, r.sent)} />}
        <StatCard label="Orders after it" value={r.orders} note={`${formatTaka(Number(r.amount))} within 7 days`} />
        <StatCard label="Said stop" value={r.stopped} note={share(r.stopped, r.sent)} />
      </div>
    </section>
  )
}
