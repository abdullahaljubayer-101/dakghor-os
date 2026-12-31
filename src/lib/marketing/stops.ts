import "server-only"

import { after } from "next/server"

import { getShopifyCredentials, type BusinessContext } from "@/lib/dal"
import { getAccessToken } from "@/lib/integrations/shopify"
import { recordMarketingStop } from "@/lib/integrations/shopify-customers"
import type { Channel } from "@/lib/notifications/events"

export type StopReason = "customer" | "owner" | "bounced" | "spam"

/**
 * Someone doesn't want marketing on this channel any more. The other channels and the messages about their orders
 * go on. True when this is new.
 */
export async function stopMarketing(ctx: BusinessContext, channel: Channel, contact: string, reason: StopReason): Promise<boolean> {
  const { error: addError } = await ctx.supabase
    .from("marketing_contacts")
    .upsert({ business_id: ctx.business.id, channel, contact }, { onConflict: "business_id,channel,contact", ignoreDuplicates: true })
  if (addError) throw addError
  const { data, error } = await ctx.supabase
    .from("marketing_contacts")
    .update({ stopped_at: new Date().toISOString(), stop_reason: reason, allowed_at: null })
    .eq("business_id", ctx.business.id)
    .eq("channel", channel)
    .eq("contact", contact)
    .is("stopped_at", null)
    .select("token")
  if (error) throw error
  if (!data.length) return false
  // An address that doesn't work says nothing about what the customer wants.
  if (reason !== "bounced") after(() => tellShopify(ctx, channel, contact))
  return true
}

/** The owner allows marketing again, because the customer asked for it. */
export async function allowMarketing(ctx: BusinessContext, channel: Channel, contact: string): Promise<void> {
  const { error } = await ctx.supabase
    .from("marketing_contacts")
    .update({ stopped_at: null, stop_reason: null, allowed_at: new Date().toISOString() })
    .eq("business_id", ctx.business.id)
    .eq("channel", channel)
    .eq("contact", contact)
  if (error) throw error
}

/** DakghorOS already remembers the stop, so when Shopify can't be reached nothing goes wrong. */
async function tellShopify(ctx: BusinessContext, channel: Channel, contact: string) {
  try {
    const { data: customers, error } = await ctx.supabase
      .from("customers")
      .select("id, shopify_customer_id")
      .eq("business_id", ctx.business.id)
      // Shopify only keeps this for the customer's own number, not for the one of an address.
      .ilike(channel === "email" ? "email" : "phone", contact.replace(/[%_\\]/g, "\\$&"))
    if (error) throw error
    if (!customers.length) return
    const creds = await getShopifyCredentials(ctx)
    if (!creds) return
    const token = await getAccessToken(creds)
    for (const c of customers) {
      await recordMarketingStop(creds, token, c.shopify_customer_id, channel)
      await ctx.supabase
        .from("customers")
        .update(channel === "email" ? { email_marketing: "UNSUBSCRIBED" } : { sms_marketing: "UNSUBSCRIBED" })
        .eq("id", c.id)
    }
  } catch (e) {
    console.error("[marketing] could not tell Shopify about a stop", e)
  }
}

/** The customer pressed Stop on the page behind the link in an SMS. */
export async function stopByToken(ctx: BusinessContext, token: string): Promise<boolean> {
  const { data: row, error } = await ctx.supabase
    .from("marketing_contacts")
    .select("channel, contact")
    .eq("business_id", ctx.business.id)
    .eq("token", token)
    .maybeSingle()
  if (error) throw error
  if (!row) return false
  const channel = row.channel as Channel
  if (!(await stopMarketing(ctx, channel, row.contact, "customer"))) return true
  // It counts for the last campaign they got.
  const { data: last } = await ctx.supabase
    .from("campaign_recipients")
    .select("id")
    .eq("business_id", ctx.business.id)
    .eq("channel", channel)
    .eq("contact", row.contact)
    .not("sent_at", "is", null)
    .order("sent_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (last) await ctx.supabase.from("campaign_recipients").update({ stopped_at: new Date().toISOString() }).eq("id", last.id)
  return true
}

export interface BrevoReport {
  event?: string
  email?: string
  camp_id?: number
}

/** Saves what Brevo says happened to a marketing email. */
export async function saveBrevoReport(ctx: BusinessContext, report: BrevoReport): Promise<void> {
  const contact = report.email?.trim().toLowerCase()
  if (!contact || !report.event) return
  const now = new Date().toISOString()

  const { data: batch, error } = await ctx.supabase
    .from("campaign_batches")
    .select("id")
    .eq("business_id", ctx.business.id)
    .eq("brevo_campaign_id", Number(report.camp_id) || 0)
    .maybeSingle()
  if (error) throw error
  const update = async (change: { status?: string; error?: string | null; sent_at?: string; opened_at?: string; clicked_at?: string; stopped_at?: string }, from?: string[]) => {
    if (!batch) return
    let query = ctx.supabase.from("campaign_recipients").update(change).eq("batch_id", batch.id).eq("contact", contact)
    if (from) query = query.in("status", from)
    const { error: saveError } = await query
    if (saveError) throw saveError
  }
  // A report can be faster than the note that it was sent, and an inbox that was full may take it later.
  const arrived = () => update({ status: "delivered", error: null }, ["sending", "sent", "failed"])

  switch (report.event) {
    case "delivered":
      return arrived()
    case "opened":
      await arrived()
      return update({ opened_at: now })
    case "click":
      await arrived()
      return update({ opened_at: now, clicked_at: now })
    case "soft_bounce":
      return update({ status: "failed", error: "The inbox didn't take it this time. It may be full." }, ["sending", "sent"])
    case "hard_bounce":
      await update({ status: "bounced", error: "This address doesn't accept emails." })
      await stopMarketing(ctx, "email", contact, "bounced")
      return
    case "spam":
      await update({ status: "complained", stopped_at: now })
      await stopMarketing(ctx, "email", contact, "spam")
      return
    case "unsubscribe":
    case "unsubscribed":
      await update({ stopped_at: now })
      await stopMarketing(ctx, "email", contact, "customer")
  }
}
