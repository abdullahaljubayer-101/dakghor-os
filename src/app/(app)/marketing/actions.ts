"use server"

import { refresh } from "next/cache"
import { z } from "zod"

import type { ActionResult } from "@/app/(app)/orders/actions"
import { getGreenWebToken, getResendCredentials, requireBusiness, type SessionContext } from "@/lib/dal"
import type { CampaignRow } from "@/lib/database.types"
import { getSmsBalance, GreenWebError } from "@/lib/integrations/greenweb"
import {
  AUDIENCES,
  BUILT_IN,
  campaignProblem,
  emailProblem,
  isAudience,
  readPicked,
  renderCampaignEmail,
  renderCampaignSms,
  SAMPLE_TOKEN,
  SMS_RESERVE,
  smsCost,
  smsProblem,
  STOP_HOST,
  type CampaignText,
} from "@/lib/marketing/content"
import { sendSoon } from "@/lib/marketing/send"
import { allowMarketing, stopMarketing } from "@/lib/marketing/stops"
import { isChannel } from "@/lib/notifications/events"
import { deliverEmail } from "@/lib/notifications/messages"
import { deliverSms } from "@/lib/notifications/sms"
import { normalizeBdPhone } from "@/lib/orders"

const GONE = "This campaign doesn't exist any more."
const fail = (message: string): ActionResult => ({ ok: false, message })
const isId = (id: unknown): id is string => z.uuid().safeParse(id).success

export async function createCampaignAction(): Promise<ActionResult & { id?: string }> {
  const ctx = await requireBusiness()
  const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "Asia/Dhaka" }).format(new Date())
  const { data, error } = await ctx.supabase
    .from("campaigns")
    .insert({ business_id: ctx.business.id, name: `Campaign of ${day}`, ...BUILT_IN })
    .select("id")
    .single()
  if (error) return fail(error.message)
  return { ok: true, message: "Draft made. Nothing is sent until you say so.", id: data.id }
}

/** The same campaign as a new draft, to change it and send it again. */
export async function copyCampaignAction(id: string): Promise<ActionResult & { id?: string }> {
  const ctx = await requireBusiness()
  const c = await loadCampaign(ctx, id)
  if (!c) return fail(GONE)
  const { data, error } = await ctx.supabase
    .from("campaigns")
    .insert({
      business_id: ctx.business.id,
      name: `${c.name.slice(0, 90)} (copy)`,
      audience: c.audience,
      picked: c.picked,
      max_people: c.max_people,
      use_email: c.use_email,
      use_sms: c.use_sms,
      sms_without_email: c.sms_without_email,
      email_subject: c.email_subject,
      email_body: c.email_body,
      sms_body: c.sms_body,
    })
    .select("id")
    .single()
  if (error) return fail(error.message)
  return { ok: true, message: "Copied into a new draft.", id: data.id }
}

const draftSchema = z.object({
  name: z.string().trim().max(100, "Use at most 100 characters for the name."),
  audience: z.string().refine(isAudience, "Choose who gets it."),
  picked: z.string().max(20_000, "That's too many people to type. Choose a group."),
  max_people: z.number().int().positive().max(100_000).nullable(),
  use_email: z.boolean(),
  use_sms: z.boolean(),
  sms_without_email: z.boolean(),
  email_subject: z.string().max(1000),
  email_body: z.string().max(20_000),
  sms_body: z.string().max(5000),
})
export type CampaignInput = z.input<typeof draftSchema>

async function loadCampaign(ctx: SessionContext, id: string): Promise<CampaignRow | null> {
  if (!isId(id)) return null
  const { data, error } = await ctx.supabase.from("campaigns").select("*").eq("business_id", ctx.business.id).eq("id", id).maybeSingle()
  if (error) throw new Error(error.message)
  return data
}

async function saveDraft(ctx: SessionContext, id: string, input: CampaignInput): Promise<{ campaign: CampaignRow } | { error: string }> {
  if (!isId(id)) return { error: GONE }
  const parsed = draftSchema.safeParse(input)
  if (!parsed.success) return { error: parsed.error.issues[0].message }
  const { picked: typed, ...rest } = parsed.data
  const { picked, wrong } = readPicked(typed)
  if (rest.audience === "picked" && wrong.length) return { error: `This isn't an email address or a Bangladeshi mobile number: ${wrong[0].slice(0, 60)}` }
  const { data, error } = await ctx.supabase
    .from("campaigns")
    .update({ ...rest, name: rest.name || "Campaign without a name", picked, email_subject: rest.email_subject.replace(/\s+/g, " ").trim() })
    .eq("business_id", ctx.business.id)
    .eq("id", id)
    .eq("status", "draft")
    .select("*")
    .maybeSingle()
  if (error) return { error: error.message }
  return data ? { campaign: data } : { error: "This campaign can't be changed any more." }
}

export async function saveCampaignAction(id: string, input: CampaignInput): Promise<ActionResult> {
  const saved = await saveDraft(await requireBusiness(), id, input)
  if ("error" in saved) return fail(saved.error)
  refresh()
  return { ok: true, message: "Saved." }
}

/** How many people a campaign reaches right now, on each channel. */
async function countPeople(ctx: SessionContext, c: CampaignRow) {
  const count = async (channel: "email" | "sms") => {
    let query = ctx.supabase
      .rpc("marketing_people", { business: ctx.business.id, who: c.audience, picked: c.picked }, { count: "exact" })
      .eq("channel", channel)
    if (channel === "sms" && c.use_email && c.sms_without_email && c.audience !== "picked") query = query.eq("has_email", false)
    const { count: people, error } = await query.limit(1)
    if (error) throw new Error(error.message)
    return Math.min(people ?? 0, c.max_people ?? Infinity)
  }
  const [emails, sms] = await Promise.all([c.use_email ? count("email") : 0, c.use_sms ? count("sms") : 0])
  return { emails, sms }
}

/** Everything that has to be right before customers get it. The numbers are counted again, whatever the browser showed. */
async function readyToSend(ctx: SessionContext, c: CampaignRow): Promise<string | null> {
  const problem = campaignProblem(c)
  if (problem) return problem
  if (c.use_email && !ctx.business.brevo_connected) return "Connect Brevo in Settings first."
  if (c.use_sms && !STOP_HOST) return "The stop link for SMS isn't set up yet, so marketing SMS can't be sent."
  const token = c.use_sms ? await getGreenWebToken(ctx) : null
  if (c.use_sms && !token) return "Connect Green Web in Settings first."
  const people = await countPeople(ctx, c)
  if (!people.emails && !people.sms) return `Nobody can get this campaign: ${AUDIENCES[c.audience as keyof typeof AUDIENCES].label} has no one left for it.`
  if (token && people.sms) {
    const cost = people.sms * smsCost(c.sms_body, ctx.business.name).taka
    try {
      const { balance } = await getSmsBalance(token)
      if (balance !== null && cost > balance - SMS_RESERVE) {
        return `The SMS cost about Tk ${Math.ceil(cost).toLocaleString("en-US")}, but Green Web has Tk ${Math.floor(balance).toLocaleString("en-US")} and Tk ${SMS_RESERVE} of it is kept for order SMS. Send it to fewer people, or add balance.`
      }
    } catch (e) {
      return e instanceof GreenWebError ? e.message : "The SMS balance can't be checked right now."
    }
  }
  return null
}

/** Sends the campaign now, or plans it. `at` is a date and time in Bangladesh, like 2027-01-31T10:00. */
export async function startCampaignAction(id: string, input: CampaignInput, at: string | null): Promise<ActionResult> {
  const ctx = await requireBusiness()
  let when: Date | null = null
  if (at !== null) {
    if (typeof at !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(at)) return fail("Choose a day and a time.")
    when = new Date(`${at}:00+06:00`)
    if (Number.isNaN(when.getTime()) || when.getTime() < Date.now()) return fail("Choose a time that is still to come.")
  }
  const saved = await saveDraft(ctx, id, input)
  if ("error" in saved) return fail(saved.error)
  const problem = await readyToSend(ctx, saved.campaign)
  if (problem) return fail(problem)

  if (when) {
    const { data, error } = await ctx.supabase
      .from("campaigns")
      .update({ status: "scheduled", scheduled_at: when.toISOString() })
      .eq("id", id)
      .eq("status", "draft")
      .select("id")
    if (error) return fail(error.message)
    if (!data.length) return fail("This campaign was already sent.")
    refresh()
    return { ok: true, message: "Planned." }
  }
  const { data: started, error } = await ctx.supabase.rpc("start_campaign", { campaign: id })
  if (error) return fail(error.message)
  if (!started) return fail("This campaign was already sent.")
  sendSoon()
  refresh()
  return { ok: true, message: "The campaign is being sent." }
}

const CHANGES = {
  pause: { from: ["sending"], to: "paused", message: "Paused. Nobody else gets it until you continue." },
  continue: { from: ["paused"], to: "sending", message: "The campaign continues." },
  cancel: { from: ["sending", "paused"], to: "cancelled", message: "Stopped for good. The people who were still waiting don't get it." },
  unplan: { from: ["scheduled"], to: "draft", message: "Back to a draft." },
} as const

export async function changeCampaignAction(id: string, change: keyof typeof CHANGES): Promise<ActionResult> {
  if (!isId(id) || !Object.hasOwn(CHANGES, change)) return fail(GONE)
  const { from, to, message } = CHANGES[change]
  const ctx = await requireBusiness()
  const { data, error } = await ctx.supabase
    .from("campaigns")
    .update({
      status: to,
      problem: null,
      ...(change === "cancel" ? { finished_at: new Date().toISOString() } : {}),
      ...(change === "unplan" ? { scheduled_at: null } : {}),
    })
    .eq("business_id", ctx.business.id)
    .eq("id", id)
    .in("status", [...from])
    .select("id")
  if (error) return fail(error.message)
  if (!data.length) {
    refresh()
    return fail("This campaign has changed in the meantime.")
  }
  if (change === "cancel") {
    const { error: skipError } = await ctx.supabase
      .from("campaign_recipients")
      .update({ status: "skipped", error: "You stopped the campaign." })
      .eq("campaign_id", id)
      .eq("status", "queued")
    if (skipError) return fail(skipError.message)
  }
  if (change === "continue") sendSoon()
  refresh()
  return { ok: true, message }
}

/** Only a draft: what was sent stays in the history. */
export async function deleteCampaignAction(id: string): Promise<ActionResult> {
  if (!isId(id)) return fail(GONE)
  const ctx = await requireBusiness()
  const { data, error } = await ctx.supabase
    .from("campaigns")
    .delete()
    .eq("business_id", ctx.business.id)
    .eq("id", id)
    .eq("status", "draft")
    .select("id")
  if (error) return fail(error.message)
  return data.length ? { ok: true, message: "Draft deleted." } : fail("Only a draft can be deleted.")
}

const textOf = (input: unknown): CampaignText | null => {
  const parsed = draftSchema.pick({ email_subject: true, email_body: true, sms_body: true }).safeParse(input)
  return parsed.success ? parsed.data : null
}

/** Goes out through Resend, so it doesn't take one of the day's marketing emails. */
export async function testCampaignEmailAction(input: CampaignText, to: string): Promise<ActionResult> {
  const text = textOf(input)
  const problem = text ? emailProblem(text) : "This text is too long."
  if (!text || problem) return fail(problem!)
  const address = z.email().safeParse(typeof to === "string" ? to.trim() : "")
  if (!address.success) return fail("Enter a valid email address for the test.")
  const ctx = await requireBusiness()
  const creds = await getResendCredentials(ctx)
  if (!creds) return fail("Connect Resend in Settings to send a test.")
  const { business } = ctx
  const email = renderCampaignEmail(
    text,
    { name: business.name, website: business.website ?? "", logoUrl: business.logo_url },
    { name: "Nusrat Jahan", stop: "https://example.com/stop" },
  )
  const result = await deliverEmail(ctx, creds, {
    event: "campaign",
    orderId: null,
    to: address.data,
    subject: `[Test] ${email.subject}`,
    html: email.html,
    text: email.text,
    isTest: true,
  })
  refresh()
  return result?.ok ? { ok: true, message: `Test sent to ${address.data}.` } : fail(result?.error ?? "Could not send the test.")
}

export async function testCampaignSmsAction(input: CampaignText, phone: string): Promise<ActionResult> {
  const text = textOf(input)
  const problem = text ? smsProblem(text.sms_body) : "This text is too long."
  if (!text || problem) return fail(problem!)
  const to = normalizeBdPhone(typeof phone === "string" ? phone : "")
  if (!to) return fail("Enter a Bangladeshi mobile number, like 01712345678.")
  const ctx = await requireBusiness()
  const token = await getGreenWebToken(ctx)
  if (!token) return fail("Connect Green Web in Settings first.")
  const result = await deliverSms(ctx, token, {
    event: "campaign",
    orderId: null,
    phone: to,
    body: renderCampaignSms(text.sms_body, { name: "Nusrat Jahan", token: SAMPLE_TOKEN }, ctx.business.name),
    isTest: true,
  })
  refresh()
  return result?.ok ? { ok: true, message: `Test SMS sent to ${to}.` } : fail(result?.error ?? "Could not send the SMS.")
}

/** Stops or allows marketing for one customer, when they ask for it by phone or chat. */
export async function setMarketingAction(channel: string, contact: string, allowed: boolean): Promise<ActionResult> {
  if (!isChannel(channel) || typeof contact !== "string" || typeof allowed !== "boolean") return fail("This can't be changed.")
  const { picked } = readPicked(contact)
  if (picked.length !== 1 || (channel === "email") !== picked[0].includes("@")) return fail("This can't be changed.")
  const ctx = await requireBusiness()
  try {
    if (allowed) await allowMarketing(ctx, channel, picked[0])
    else await stopMarketing(ctx, channel, picked[0], "owner")
  } catch (e) {
    console.error("[marketing]", e)
    return fail("Could not save it. Try again.")
  }
  refresh()
  const what = channel === "email" ? "Marketing emails" : "Marketing SMS"
  return { ok: true, message: allowed ? `${what} are allowed again.` : `${what} are stopped.` }
}
