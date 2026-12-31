"use client"

import { Loader2Icon, MailIcon, MessageSquareTextIcon, PlusIcon, SendIcon } from "lucide-react"
import { useRef, useState, useTransition } from "react"

import type { ActionResult } from "@/app/(app)/orders/actions"
import { showResult } from "@/components/action-result"
import { ProductThumb } from "@/components/product-thumb"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { CampaignRow } from "@/lib/database.types"
import {
  AUDIENCES,
  campaignProblem,
  EMAILS_A_DAY,
  emailProblem,
  readPicked,
  renderCampaignEmail,
  renderCampaignSms,
  SAMPLE_TOKEN,
  smsCost,
  smsProblem,
  STOP_HOST,
  type Audience,
} from "@/lib/marketing/content"
import { thumb } from "@/lib/inventory"
import { BODY_MAX, SUBJECT_MAX } from "@/lib/notifications/events"
import type { EmailShop } from "@/lib/notifications/render"
import { formatTaka } from "@/lib/orders"

import { saveCampaignAction, startCampaignAction, testCampaignEmailAction, testCampaignSmsAction, type CampaignInput } from "../actions"
import { EmailFrame, SmsBubble } from "./previews"

interface Product {
  title: string
  handle: string | null
  price: number
  image_url: string | null
}
interface Reach {
  audience: string
  emails: number
  phones: number
  phones_without_email: number
}

const TEXTAREA =
  "w-full rounded-lg border border-input bg-transparent px-2.5 py-1.5 text-base leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm"
const count = (n: number) => n.toLocaleString("en-US")

export function CampaignEditor({
  campaign,
  shop,
  reach,
  products,
  balance,
  emailReady,
  smsReady,
  testEmail,
}: {
  campaign: CampaignRow
  shop: EmailShop
  reach: Reach[]
  products: Product[]
  balance: number | null
  emailReady: boolean
  smsReady: boolean
  /** Null when Resend isn't connected, because that's what sends the tests. */
  testEmail: string | null
}) {
  const saved: CampaignInput = {
    name: campaign.name,
    audience: campaign.audience,
    picked: campaign.picked.join("\n"),
    max_people: campaign.max_people,
    use_email: campaign.use_email,
    use_sms: campaign.use_sms,
    sms_without_email: campaign.sms_without_email,
    email_subject: campaign.email_subject,
    email_body: campaign.email_body,
    sms_body: campaign.sms_body,
  }
  const [c, setC] = useState(saved)
  const [saving, startSaving] = useTransition()
  const [confirming, setConfirming] = useState(false)
  const set = (change: Partial<CampaignInput>) => setC((now) => ({ ...now, ...change }))
  /** Where the cursor was in the email. Null until you click in it. */
  const cursor = useRef<number | null>(null)

  const audience = c.audience as Audience
  const { picked, wrong } = readPicked(c.picked)
  const group = reach.find((r) => r.audience === audience)
  const most = c.max_people ?? Infinity
  const emails = !c.use_email ? 0 : Math.min(most, audience === "picked" ? picked.filter((p) => p.includes("@")).length : (group?.emails ?? 0))
  const phones =
    audience === "picked"
      ? picked.filter((p) => !p.includes("@")).length
      : ((c.use_email && c.sms_without_email ? group?.phones_without_email : group?.phones) ?? 0)
  const texts = c.use_sms ? Math.min(most, phones) : 0
  const cost = smsCost(c.sms_body, shop.name)
  const days = Math.ceil(emails / EMAILS_A_DAY)

  const changed = (Object.keys(saved) as (keyof CampaignInput)[]).some((k) => saved[k] !== c[k])
  const problem =
    campaignProblem({ ...c, picked }) ??
    (audience === "picked" && wrong.length ? `This isn't an email address or a Bangladeshi mobile number: ${wrong[0].slice(0, 60)}` : null) ??
    (c.use_email && !emailReady ? "Connect Brevo in Settings to send emails." : null) ??
    (c.use_sms && !smsReady ? "Connect Green Web in Settings to send SMS." : null) ??
    (c.use_sms && !STOP_HOST ? "The stop link for SMS still has to be set up." : null) ??
    (emails + texts === 0 ? "Nobody in this group can get it." : null)

  /** Puts text on lines of its own where the cursor is, or at the end. */
  function insert(block: string) {
    const at = cursor.current ?? c.email_body.length
    const before = c.email_body.slice(0, at).trimEnd()
    const after = c.email_body.slice(at).trimStart()
    set({ email_body: [before, block, after].filter(Boolean).join("\n\n") })
    // The next product goes below this one.
    if (cursor.current !== null) cursor.current = before.length + block.length + (before ? 2 : 0)
  }
  const site = shop.website.replace(/^https?:\/\//, "").replace(/\/$/, "")
  const email = renderCampaignEmail(c, shop, { name: "Nusrat Jahan", stop: "#" })

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Who gets it</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="grid content-start gap-1.5">
            <Label htmlFor="name">Name of the campaign</Label>
            <Input id="name" value={c.name} maxLength={100} autoComplete="off" onChange={(e) => set({ name: e.target.value })} />
            <p className="text-xs text-muted-foreground">Only you see it.</p>
          </div>
          <div className="grid content-start gap-1.5">
            <Label>Customers</Label>
            <Select
              items={Object.entries(AUDIENCES).map(([value, a]) => ({ value, label: a.label }))}
              value={c.audience}
              onValueChange={(v) => v && set({ audience: v as Audience })}
            >
              <SelectTrigger aria-label="Customers" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {Object.entries(AUDIENCES).map(([value, a]) => (
                  <SelectItem key={value} value={value}>
                    {a.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {AUDIENCES[audience].who}.
              {group && ` ${count(group.emails)} by email, ${count(group.phones)} by SMS.`} People who said stop are never included.
            </p>
          </div>
          {audience === "picked" && (
            <div className="grid gap-1.5 md:col-span-2">
              <Label htmlFor="picked">Emails and phone numbers, one on each line</Label>
              <textarea id="picked" rows={4} value={c.picked} onChange={(e) => set({ picked: e.target.value })} className={TEXTAREA} />
              {wrong.length > 0 && <p className="text-xs text-destructive">Not an email address or mobile number: {wrong.slice(0, 3).join(", ").slice(0, 120)}</p>}
            </div>
          )}
          <div className="grid content-start gap-2">
            <p className="text-sm font-medium">Send by</p>
            <Tick label="Email" checked={c.use_email} onChange={(use_email) => set({ use_email })} />
            <Tick label="SMS" checked={c.use_sms} onChange={(use_sms) => set({ use_sms })} />
            {c.use_email && c.use_sms && audience !== "picked" && (
              <Tick
                label="SMS only to people without an email address"
                checked={c.sms_without_email}
                onChange={(sms_without_email) => set({ sms_without_email })}
              />
            )}
          </div>
          <div className="grid content-start gap-1.5">
            <Label htmlFor="most">At most this many people (optional)</Label>
            <Input
              id="most"
              type="number"
              min={1}
              inputMode="numeric"
              value={c.max_people ?? ""}
              onChange={(e) => {
                const n = Math.floor(Number(e.target.value))
                set({ max_people: n > 0 ? n : null })
              }}
            />
            <p className="text-xs text-muted-foreground">Counts for email and SMS separately. Whoever ordered last comes first.</p>
          </div>
        </CardContent>
      </Card>

      {c.use_email && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MailIcon className="size-4 text-muted-foreground" />
              Email
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-6 lg:grid-cols-2">
            <div className="grid min-w-0 content-start gap-4">
              <div className="grid gap-1.5">
                <Label htmlFor="subject">Subject</Label>
                <Input id="subject" value={c.email_subject} maxLength={SUBJECT_MAX} autoComplete="off" onChange={(e) => set({ email_subject: e.target.value })} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="email-body">Message</Label>
                <textarea
                  id="email-body"
                  rows={16}
                  value={c.email_body}
                  maxLength={BODY_MAX.email}
                  onChange={(e) => set({ email_body: e.target.value })}
                  onBlur={(e) => (cursor.current = e.target.selectionStart)}
                  className={TEXTAREA}
                />
                <Problem text={emailProblem(c)} />
                <p className="text-xs text-muted-foreground">
                  {"{name}"} and {"{shop}"} are filled in for each person. Start a line with # for a title, put ** around words to make them
                  bold, and leave an empty line between paragraphs. On a line of its own, [text](link) becomes a button and ![text](link) a
                  picture. The stop link is added by itself.
                </p>
              </div>
              <ProductPicker
                products={products}
                onPick={(p) =>
                  insert(
                    [
                      p.image_url && `![${p.title.replace(/[[\]]/g, "")}](${thumb(p.image_url, 1008)})`,
                      `**${p.title.replaceAll("*", "")}**\n${formatTaka(Number(p.price))}`,
                      site && `[View it in the shop](https://${site}/products/${p.handle})`,
                    ]
                      .filter(Boolean)
                      .join("\n\n"),
                  )
                }
              />
            </div>
            <div className="grid min-w-0 content-start gap-4">
              <EmailFrame subject={email.subject} html={email.html} />
              <TestForm
                id="test-email"
                type="email"
                start={testEmail ?? ""}
                disabled={testEmail === null || Boolean(emailProblem(c))}
                note={testEmail === null ? "Connect Resend in Settings to send a test." : "The stop link in a test does nothing."}
                send={(to) => testCampaignEmailAction(c, to)}
              />
            </div>
          </CardContent>
        </Card>
      )}

      {c.use_sms && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <MessageSquareTextIcon className="size-4 text-muted-foreground" />
              SMS
            </CardTitle>
          </CardHeader>
          <CardContent className="grid gap-6 lg:grid-cols-2">
            <div className="grid min-w-0 content-start gap-1.5">
              <Label htmlFor="sms-body">Message</Label>
              <textarea
                id="sms-body"
                rows={5}
                value={c.sms_body}
                maxLength={BODY_MAX.sms}
                onChange={(e) => set({ sms_body: e.target.value })}
                className={TEXTAREA}
              />
              <Problem text={smsProblem(c.sms_body)} />
              <p className="text-xs text-muted-foreground">
                {"{name}"} and {"{shop}"} are filled in for each person. The last line with the stop link is added by itself, and every person
                gets a link of their own.
              </p>
            </div>
            <div className="grid min-w-0 content-start gap-4">
              <SmsBubble text={renderCampaignSms(c.sms_body, { name: "Nusrat Jahan", token: SAMPLE_TOKEN }, shop.name)} />
              <TestForm
                id="test-sms"
                type="tel"
                start=""
                disabled={!smsReady || Boolean(smsProblem(c.sms_body))}
                note={`A test costs the same as a real SMS. The stop link in it ${STOP_HOST ? "only shows a page" : "doesn't work yet"}.`}
                send={(to) => testCampaignSmsAction(c, to)}
              />
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Send</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3 text-sm">
          <ul className="grid gap-1 text-muted-foreground">
            {c.use_email && (
              <li>
                Email to {count(emails)} {emails === 1 ? "person" : "people"}
                {days > 1 && `, spread over about ${days} days, because Brevo sends ${EMAILS_A_DAY} free emails a day`}.
              </li>
            )}
            {c.use_sms && (
              <li>
                SMS to {count(texts)} {texts === 1 ? "person" : "people"}, about Tk {count(Math.ceil(texts * cost.taka))}
                {balance !== null && ` of the Tk ${count(Math.floor(balance))} at Green Web`}. They only go out from 9 AM to 8 PM.
              </li>
            )}
          </ul>
          {problem && <p className="text-amber-800">{problem}</p>}
          <div className="flex flex-wrap gap-2">
            <Button disabled={Boolean(problem) || saving} onClick={() => setConfirming(true)}>
              <SendIcon />
              Send or plan
            </Button>
            <Button
              variant="outline"
              disabled={saving || !changed}
              onClick={() => startSaving(async () => showResult(await saveCampaignAction(campaign.id, c)))}
            >
              {saving && <Loader2Icon className="animate-spin" />}
              Save draft
            </Button>
          </div>
        </CardContent>
      </Card>

      <SendDialog
        open={confirming}
        onOpenChange={setConfirming}
        what={[emails && `${count(emails)} email${emails === 1 ? "" : "s"}`, texts && `${count(texts)} SMS for about Tk ${count(Math.ceil(texts * cost.taka))}`]
          .filter(Boolean)
          .join(" and ")}
        send={(at) => startCampaignAction(campaign.id, c, at)}
      />
    </div>
  )
}

const Problem = ({ text }: { text: string | null }) =>
  text && (
    <p role="alert" className="text-xs text-destructive">
      {text}
    </p>
  )

function Tick({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <Label className="w-fit font-normal">
      <Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} />
      {label}
    </Label>
  )
}

function SendDialog({
  open,
  onOpenChange,
  what,
  send,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  what: string
  send: (at: string | null) => Promise<ActionResult>
}) {
  const [at, setAt] = useState("")
  const [pending, start] = useTransition()
  const run = (when: string | null) =>
    start(async () => {
      const result = await send(when)
      showResult(result)
      if (result.ok) onOpenChange(false)
    })
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Send to your customers?</DialogTitle>
          <DialogDescription>
            This sends {what}. You can pause it while it&apos;s going out, but messages that were already sent can&apos;t be taken back.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-1.5">
          <Label htmlFor="at">Or plan it for later (Bangladesh time)</Label>
          <div className="flex flex-wrap gap-2">
            <Input id="at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className="w-56" />
            <Button variant="outline" disabled={pending || !at} onClick={() => run(at)}>
              Plan it
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Planned campaigns start between 9 AM and 8 PM, up to 45 minutes after the time you choose.</p>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="outline" disabled={pending} onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={pending} onClick={() => run(null)}>
            {pending && <Loader2Icon className="animate-spin" />}
            Send now
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function TestForm({
  id,
  type,
  start: first,
  disabled,
  note,
  send,
}: {
  id: string
  type: "email" | "tel"
  start: string
  disabled: boolean
  note: string
  send: (to: string) => Promise<ActionResult>
}) {
  const [to, setTo] = useState(first)
  const [pending, start] = useTransition()
  return (
    <form
      className="grid gap-1.5"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => showResult(await send(to)))
      }}
    >
      <Label htmlFor={id}>Send a test to</Label>
      <div className="flex gap-2">
        <Input
          id={id}
          type={type}
          required
          value={to}
          autoComplete={type}
          placeholder={type === "tel" ? "Your number, like 01712345678" : ""}
          onChange={(e) => setTo(e.target.value)}
        />
        <Button type="submit" variant="outline" disabled={disabled || pending}>
          {pending ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
          Send test
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{note}</p>
    </form>
  )
}

/** Adds a product with its picture, price and a button. Only products that are in stock. */
function ProductPicker({ products, onPick }: { products: Product[]; onPick: (p: Product) => void }) {
  const [q, setQ] = useState("")
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const found = products.filter((p) => words.every((w) => p.title.toLowerCase().includes(w))).slice(0, 5)
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="product">Add a product</Label>
      <Input id="product" type="search" placeholder="Search your products in stock" value={q} autoComplete="off" onChange={(e) => setQ(e.target.value)} />
      <ul className="grid gap-1">
        {found.map((p) => (
          <li key={p.handle}>
            <button
              type="button"
              onClick={() => onPick(p)}
              className="flex w-full items-center gap-2 rounded-lg border p-1.5 text-left text-sm transition-colors hover:bg-muted/40"
            >
              <ProductThumb url={p.image_url} className="size-8" />
              <span className="min-w-0 flex-1 truncate">{p.title}</span>
              <span className="shrink-0 text-muted-foreground">{formatTaka(Number(p.price))}</span>
              <PlusIcon className="size-4 shrink-0 text-muted-foreground" />
            </button>
          </li>
        ))}
        {found.length === 0 && <li className="text-xs text-muted-foreground">No product in stock with this name.</li>}
      </ul>
    </div>
  )
}
