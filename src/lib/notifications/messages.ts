import "server-only"

import type { BusinessContext } from "@/lib/dal"
import { ResendError, sendEmail } from "@/lib/integrations/resend"

/** From the first to the last thing that can happen, so a report that comes in late never turns a message back. */
export const MESSAGE_STATUSES = ["sending", "sent", "delayed", "delivered", "failed", "bounced", "complained"] as const
export type MessageStatus = (typeof MESSAGE_STATUSES)[number]

const before = (status: MessageStatus) => MESSAGE_STATUSES.slice(0, MESSAGE_STATUSES.indexOf(status))

const ALREADY_THERE = "23505"

/** Sends one email and keeps it in the history, also when it fails. Null when this one was already sent. */
export async function deliverEmail(
  ctx: BusinessContext,
  creds: { apiKey: string; from: string },
  message: { event: string; orderId: string | null; orderEventId?: string; to: string; subject: string; html: string; text: string; isTest?: boolean },
): Promise<{ ok: true } | { ok: false; error: string } | null> {
  const { data: row, error } = await ctx.supabase
    .from("messages")
    .insert({
      business_id: ctx.business.id,
      order_id: message.orderId,
      order_event_id: message.orderEventId ?? null,
      event: message.event,
      channel: "email",
      recipient: message.to,
      subject: message.subject,
      body: message.text,
      is_test: message.isTest ?? false,
    })
    .select("id")
    .single()
  if (error) return error.code === ALREADY_THERE ? null : { ok: false, error: error.message }

  try {
    const providerId = await sendEmail(creds.apiKey, {
      messageId: row.id,
      from: creds.from,
      fromName: ctx.business.name,
      to: message.to,
      subject: message.subject,
      html: message.html,
      text: message.text,
    })
    // Resend's first report can be faster than this, so only a message that is still "sending" moves on.
    const { error: saveError } = await ctx.supabase
      .from("messages")
      .update({ status: "sent", provider_id: providerId })
      .eq("id", row.id)
      .eq("status", "sending")
    if (saveError) console.error("[messages] could not save that it was sent", saveError)
    return { ok: true }
  } catch (e) {
    const reason = e instanceof ResendError ? e.message : "Could not send the email."
    if (!(e instanceof ResendError)) console.error("[messages]", e)
    await ctx.supabase.from("messages").update({ status: "failed", error: reason }).eq("id", row.id)
    return { ok: false, error: reason }
  }
}

const REPORTED: Record<string, MessageStatus> = {
  "email.sent": "sent",
  "email.delivery_delayed": "delayed",
  "email.delivered": "delivered",
  "email.failed": "failed",
  "email.suppressed": "failed",
  "email.bounced": "bounced",
  "email.complained": "complained",
}

export interface ResendReport {
  type?: string
  data?: {
    email_id?: string
    tags?: Record<string, string> | { name: string; value: string }[]
    bounce?: { type?: string; message?: string }
    failed?: { reason?: string }
  }
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

/**
 * Saves what Resend says happened to an email. Emails that DakghorOS didn't send (replies from Gmail) are ignored.
 * True when an email about an order never arrived, so the customer can still get an SMS.
 */
export async function saveReport(ctx: BusinessContext, report: ResendReport): Promise<boolean> {
  const status = REPORTED[report.type ?? ""]
  const tags = report.data?.tags
  const id = Array.isArray(tags) ? tags.find((t) => t.name === "message")?.value : tags?.message
  if (!status || !id || !UUID.test(id)) return false
  const error =
    report.type === "email.suppressed"
      ? "Resend didn't send it, because an earlier email to this address bounced."
      : status === "bounced"
        ? report.data?.bounce?.type === "Transient"
          ? "The inbox didn't take it this time. It may be full."
          : "This address doesn't accept emails. Ask the customer for the right one."
        : status === "failed"
          ? (report.data?.failed?.reason ?? "Resend could not send it.")
          : null
  // Resend's own words are long and technical, so they only go to the log.
  if (status === "bounced") console.warn("[messages] bounced", id, report.data?.bounce?.type, report.data?.bounce?.message)
  const { error: saveError } = await ctx.supabase
    .from("messages")
    .update({ status, provider_id: report.data?.email_id ?? null, error })
    .eq("business_id", ctx.business.id)
    .eq("id", id)
    .in("status", before(status))
  if (saveError) throw saveError
  if (status !== "failed" && status !== "bounced") return false

  // Opened again, so the next round sees that the email didn't make it. An SMS that already went out isn't repeated.
  const { data: message, error: readError } = await ctx.supabase
    .from("messages")
    .select("order_event_id")
    .eq("business_id", ctx.business.id)
    .eq("id", id)
    .eq("status", status)
    .maybeSingle()
  if (readError) throw readError
  if (!message?.order_event_id) return false
  const { error: openError } = await ctx.supabase.from("order_events").update({ handled_at: null }).eq("id", message.order_event_id)
  if (openError) throw openError
  return true
}
