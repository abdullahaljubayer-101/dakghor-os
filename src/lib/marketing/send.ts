import "server-only"

import { after } from "next/server"

import { getBrevoCredentials, getGreenWebToken, type BusinessContext } from "@/lib/dal"
import type { CampaignRow } from "@/lib/database.types"
import { eachLimit } from "@/lib/each-limit"
import {
  BrevoError,
  campaignWasSent,
  createAudience,
  createCampaign,
  deleteCampaign,
  emailsLeft,
  sendCampaign,
} from "@/lib/integrations/brevo"
import { getSmsBalance, GreenWebError, sendSms } from "@/lib/integrations/greenweb"
import { jobContext } from "@/lib/jobs/context"

import { BREVO_FILLS_IN, cleanName, EMAILS_A_DAY, renderCampaignEmail, renderCampaignSms, SMS_RESERVE, smsAllowed, STOP_HOST } from "./content"

const MINUTE = 60_000
/** SMS are taken in small groups, so a run that stops halfway leaves few of them unclear. */
const SMS_GROUP = 20
const NO_ANSWER = "Nobody knows if this one was sent, because DakghorOS stopped in the middle. It isn't sent again."

/** Pauses with a reason that Marketing shows. */
async function pause(ctx: BusinessContext, id: string, problem: string) {
  const { error } = await ctx.supabase.from("campaigns").update({ status: "paused", problem }).eq("id", id).eq("status", "sending")
  if (error) throw error
}

async function noteProblem(ctx: BusinessContext, id: string, problem: string | null) {
  const { error } = await ctx.supabase.from("campaigns").update({ problem }).eq("id", id)
  if (error) throw error
}

/** Starts the campaigns that were planned for now. */
async function startPlanned(ctx: BusinessContext) {
  const { data, error } = await ctx.supabase
    .from("campaigns")
    .select("id")
    .eq("business_id", ctx.business.id)
    .eq("status", "scheduled")
    .lte("scheduled_at", new Date().toISOString())
  if (error) throw error
  for (const { id } of data) {
    const { error: startError } = await ctx.supabase.rpc("start_campaign", { campaign: id })
    if (startError) throw startError
  }
}

/** Gives a group of emails back, so the next run sends them. Only when it's sure that Brevo sent none of them. */
async function giveBack(ctx: BusinessContext, batchId: string) {
  const { error } = await ctx.supabase
    .from("campaign_recipients")
    .update({ status: "queued", batch_id: null, claimed_at: null })
    .eq("batch_id", batchId)
    .eq("status", "sending")
  if (error) throw error
}

async function markBatchSent(ctx: BusinessContext, batchId: string) {
  const now = new Date().toISOString()
  // Brevo's first reports can be faster than this: those people already have a result, but no time yet.
  const [a, b, c] = await Promise.all([
    ctx.supabase.from("campaign_recipients").update({ sent_at: now }).eq("batch_id", batchId).is("sent_at", null),
    ctx.supabase.from("campaign_recipients").update({ status: "sent" }).eq("batch_id", batchId).eq("status", "sending"),
    ctx.supabase.from("campaign_batches").update({ sent_at: now }).eq("id", batchId),
  ])
  const error = a.error ?? b.error ?? c.error
  if (error) throw error
}

/** Finds out what became of messages that an earlier run left in the middle. */
async function settleUnfinished(ctx: BusinessContext, apiKey: string | null) {
  const old = new Date(Date.now() - 10 * MINUTE).toISOString()
  const { error } = await ctx.supabase
    .from("campaign_recipients")
    .update({ status: "failed", error: NO_ANSWER })
    .eq("business_id", ctx.business.id)
    .eq("channel", "sms")
    .eq("status", "sending")
    .lt("claimed_at", old)
  if (error) throw error

  const { data: stuck, error: stuckError } = await ctx.supabase
    .from("campaign_recipients")
    .select("batch_id")
    .eq("business_id", ctx.business.id)
    .eq("channel", "email")
    .eq("status", "sending")
    .lt("claimed_at", old)
    .limit(1000)
  if (stuckError) throw stuckError
  for (const batchId of new Set(stuck.map((r) => r.batch_id))) {
    if (!batchId) continue
    const { data: batch, error: batchError } = await ctx.supabase.from("campaign_batches").select("brevo_campaign_id").eq("id", batchId).single()
    if (batchError) throw batchError
    if (!batch.brevo_campaign_id) await giveBack(ctx, batchId)
    else if (apiKey) {
      if (await campaignWasSent(apiKey, batch.brevo_campaign_id)) await markBatchSent(ctx, batchId)
      else {
        // The unsent copy goes first: if someone sent it by hand at Brevo later, people would get it twice.
        await deleteCampaign(apiKey, batch.brevo_campaign_id).catch(() => {})
        await giveBack(ctx, batchId)
      }
    }
  }
}

/** Sends the next group of a campaign's emails. Returns how many went out. */
async function sendEmailBatch(ctx: BusinessContext, creds: { apiKey: string; from: string }, campaign: CampaignRow, limit: number): Promise<number> {
  const { business } = ctx
  const { data: batch, error } = await ctx.supabase
    .from("campaign_batches")
    .insert({ business_id: business.id, campaign_id: campaign.id })
    .select("id")
    .single()
  if (error) throw error
  const { data: people, error: takeError } = await ctx.supabase.rpc("take_recipients", {
    campaign: campaign.id,
    on_channel: "email",
    how_many: limit,
    in_batch: batch.id,
  })
  if (takeError) throw takeError
  if (!people.length) return 0

  let brevoId: number | null = null
  try {
    const email = renderCampaignEmail(
      campaign,
      { name: business.name, website: business.website ?? "", logoUrl: business.logo_url },
      BREVO_FILLS_IN,
    )
    const label = `${campaign.name} (${new Date().toISOString().slice(0, 16).replace("T", " ")})`
    const listId = await createAudience(creds.apiKey, label, people.map((p) => ({ email: p.contact, name: cleanName(p.name) })))
    brevoId = await createCampaign(creds.apiKey, { name: label, from: creds.from, fromName: business.name, subject: email.subject, html: email.html, listId })
    const { error: saveError } = await ctx.supabase.from("campaign_batches").update({ brevo_campaign_id: brevoId }).eq("id", batch.id)
    if (saveError) throw saveError
  } catch (e) {
    if (brevoId) await deleteCampaign(creds.apiKey, brevoId).catch(() => {})
    await giveBack(ctx, batch.id)
    throw e
  }
  try {
    await sendCampaign(creds.apiKey, brevoId)
  } catch (e) {
    // No answer doesn't mean that it wasn't sent, so Brevo is asked. If that fails too, a later run asks again.
    if (!(await campaignWasSent(creds.apiKey, brevoId))) {
      await deleteCampaign(creds.apiKey, brevoId).catch(() => {})
      await giveBack(ctx, batch.id)
      throw e
    }
  }
  await markBatchSent(ctx, batch.id)
  return people.length
}

async function sendEmails(ctx: BusinessContext, campaigns: CampaignRow[]): Promise<number> {
  const waiting = await withQueue(ctx, campaigns, "email")
  if (!waiting.length) return 0
  const creds = await getBrevoCredentials(ctx)
  if (!creds) {
    for (const c of waiting) await pause(ctx, c.id, "Connect Brevo in Settings, then continue.")
    return 0
  }
  let sent = 0
  for (const campaign of waiting) {
    try {
      const left = (await emailsLeft(creds.apiKey)) ?? EMAILS_A_DAY
      if (left < 1) return sent
      sent += await sendEmailBatch(ctx, creds, campaign, Math.min(left, EMAILS_A_DAY))
      await noteProblem(ctx, campaign.id, null)
    } catch (e) {
      if (!(e instanceof BrevoError)) throw e
      if (e.later) await noteProblem(ctx, campaign.id, e.message)
      else await pause(ctx, campaign.id, e.message)
    }
  }
  return sent
}

async function sendTexts(ctx: BusinessContext, campaigns: CampaignRow[], until: number): Promise<number> {
  if (!smsAllowed(new Date())) return 0
  const waiting = await withQueue(ctx, campaigns, "sms")
  if (!waiting.length) return 0
  const token = await getGreenWebToken(ctx)
  if (!token || !STOP_HOST) {
    for (const c of waiting) await pause(ctx, c.id, token ? "The stop link for SMS isn't set up yet." : "Connect Green Web in Settings, then continue.")
    return 0
  }
  let sent = 0
  for (const campaign of waiting) {
    for (let round = 0; Date.now() < until && smsAllowed(new Date()); round++) {
      if (round % 5 === 0) {
        let balance: number | null = null
        try {
          ;({ balance } = await getSmsBalance(token))
        } catch (e) {
          if (!(e instanceof GreenWebError)) throw e
          await pause(ctx, campaign.id, e.message)
          break
        }
        if (balance !== null && balance < SMS_RESERVE) {
          await pause(ctx, campaign.id, `Only Tk ${balance} is left at Green Web, and DakghorOS keeps Tk ${SMS_RESERVE} for order SMS. Add balance, then continue.`)
          break
        }
      }
      const { data: people, error } = await ctx.supabase.rpc("take_recipients", { campaign: campaign.id, on_channel: "sms", how_many: SMS_GROUP })
      if (error) throw error
      if (!people.length) break
      let failed = 0
      let reason = ""
      await eachLimit(people, 5, async (p) => {
        let problem: string | null = p.token ? null : "There is no stop link for this number."
        if (p.token) {
          try {
            await sendSms(token, p.contact, renderCampaignSms(campaign.sms_body, { name: p.name, token: p.token }, ctx.business.name))
          } catch (e) {
            problem = e instanceof GreenWebError ? e.message : "Could not send the SMS."
            if (!(e instanceof GreenWebError)) console.error("[marketing sms]", e)
          }
        }
        if (problem) {
          failed++
          reason = problem
        } else sent++
        const { error: saveError } = await ctx.supabase
          .from("campaign_recipients")
          .update(problem ? { status: "failed", error: problem } : { status: "sent", sent_at: new Date().toISOString() })
          .eq("id", p.id)
        if (saveError) console.error("[marketing sms] could not save the result", saveError)
      })
      // When nobody in a group gets it, the problem isn't one phone number.
      if (failed === people.length && failed > 2) {
        await pause(ctx, campaign.id, `The last ${failed} SMS all failed. ${reason}`)
        break
      }
    }
  }
  return sent
}

/** The campaigns that still have someone waiting on this channel. */
async function withQueue(ctx: BusinessContext, campaigns: CampaignRow[], channel: "email" | "sms"): Promise<CampaignRow[]> {
  const out: CampaignRow[] = []
  for (const c of campaigns) if (await countOpen(ctx, c.id, ["queued"], channel)) out.push(c)
  return out
}

async function countOpen(ctx: BusinessContext, id: string, statuses: string[], channel?: "email" | "sms"): Promise<number> {
  let query = ctx.supabase.from("campaign_recipients").select("id", { count: "exact", head: true }).eq("campaign_id", id).in("status", statuses)
  if (channel) query = query.eq("channel", channel)
  const { count, error } = await query
  if (error) throw error
  return count ?? 0
}

/**
 * Sends whatever is due: planned campaigns that start now, today's part of the emails, and SMS while it's between
 * 9 AM and 8 PM. Everyone is taken from the list first, so two runs at the same time never send to the same person.
 */
export async function runMarketing(ctx: BusinessContext, seconds = 240): Promise<{ emails: number; sms: number }> {
  const until = Date.now() + seconds * 1000
  const brevo = await getBrevoCredentials(ctx)
  await settleUnfinished(ctx, brevo?.apiKey ?? null).catch((e) => console.error("[marketing] unfinished", e))
  await startPlanned(ctx)

  const { data: campaigns, error } = await ctx.supabase
    .from("campaigns")
    .select("*")
    .eq("business_id", ctx.business.id)
    .eq("status", "sending")
    .order("started_at")
  if (error) throw error
  if (!campaigns.length) return { emails: 0, sms: 0 }

  const [emails, sms] = await Promise.allSettled([sendEmails(ctx, campaigns), sendTexts(ctx, campaigns, until)])
  for (const c of campaigns) {
    if (await countOpen(ctx, c.id, ["queued", "sending"])) continue
    const { error: doneError } = await ctx.supabase
      .from("campaigns")
      .update({ status: "done", finished_at: new Date().toISOString() })
      .eq("id", c.id)
      .eq("status", "sending")
    if (doneError) throw doneError
  }
  for (const r of [emails, sms]) if (r.status === "rejected") throw r.reason
  return { emails: emails.status === "fulfilled" ? emails.value : 0, sms: sms.status === "fulfilled" ? sms.value : 0 }
}

/** Starts sending once the answer is out, so you don't wait for it. The schedule sends what's left. */
export function sendSoon() {
  after(async () => {
    try {
      await runMarketing(await jobContext())
    } catch (e) {
      console.error("[marketing]", e)
    }
  })
}
