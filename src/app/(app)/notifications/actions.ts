"use server"

import { refresh } from "next/cache"
import { z } from "zod"

import type { ActionResult } from "@/app/(app)/orders/actions"
import { getGreenWebToken, getResendCredentials, requireBusiness } from "@/lib/dal"
import { BODY_MAX, defaultText, findEvent, isChannel, SUBJECT_MAX, type Channel } from "@/lib/notifications/events"
import { deliverEmail } from "@/lib/notifications/messages"
import { renderEmail, renderSms, SAMPLE_ITEMS, sampleDetails, textProblem } from "@/lib/notifications/render"
import { deliverSms, resendSms } from "@/lib/notifications/sms"
import { normalizeBdPhone } from "@/lib/orders"

const textSchema = z.object({ subject: z.string().max(1000), body: z.string().max(20000) })
export type MessageText = z.infer<typeof textSchema>

/** The event, and the text when it can be used. Everything here comes from the browser, so it's checked again. */
function readText(eventId: string, channel: string, input: MessageText) {
  const event = findEvent(eventId)
  if (!event || !isChannel(channel) || (channel === "email" && !event.email)) return { error: "This message doesn't exist." }
  const parsed = textSchema.safeParse(input)
  if (!parsed.success) return { error: "This text is too long." }
  const text = {
    subject: channel === "email" ? parsed.data.subject.replace(/\s+/g, " ").trim() : "",
    body: parsed.data.body.replaceAll("\r\n", "\n").trim(),
  }
  if (channel === "email" && !text.subject) return { error: "Write a subject." }
  if (!text.body) return { error: "Write a message." }
  if (text.subject.length > SUBJECT_MAX) return { error: `Use at most ${SUBJECT_MAX} characters for the subject.` }
  if (text.body.length > BODY_MAX[channel]) return { error: `Use at most ${BODY_MAX[channel]} characters for the message.` }
  const problem = textProblem(event, channel, text)
  if (problem) return { error: problem }
  return { event, channel: channel as Channel, text }
}

export async function switchNotificationAction(eventId: string, channel: string, enabled: boolean): Promise<ActionResult> {
  const event = findEvent(eventId)
  if (!event || !isChannel(channel) || (channel === "email" && !event.email) || typeof enabled !== "boolean") {
    return { ok: false, message: "This message doesn't exist." }
  }
  const ctx = await requireBusiness()
  if (enabled && channel === "sms" && !ctx.business.greenweb_connected) return { ok: false, message: "Connect Green Web in Settings first." }
  if (enabled && channel === "email" && !ctx.business.resend_connected) return { ok: false, message: "Connect Resend in Settings first." }
  const { error } = await ctx.supabase.from("notification_settings").upsert({
    business_id: ctx.business.id,
    event: eventId,
    channel,
    enabled,
    enabled_at: enabled ? new Date().toISOString() : null,
  })
  if (error) return { ok: false, message: error.message }
  refresh()
  return { ok: true, message: enabled ? "Switched on." : "Switched off." }
}

export async function saveTextAction(eventId: string, channel: string, input: MessageText): Promise<ActionResult> {
  const read = readText(eventId, channel, input)
  if ("error" in read) return { ok: false, message: read.error! }
  const ctx = await requireBusiness()
  // The same words as the built-in text count as "not changed", so later improvements to it still arrive.
  const original = defaultText(read.event, read.channel)
  const same = original.subject === read.text.subject && original.body === read.text.body
  const { error } = await ctx.supabase.from("notification_settings").upsert({
    business_id: ctx.business.id,
    event: read.event.id,
    channel: read.channel,
    subject: same || read.channel === "sms" ? null : read.text.subject,
    body: same ? null : read.text.body,
  })
  if (error) return { ok: false, message: error.message }
  refresh()
  return { ok: true, message: "Saved." }
}

/** Sends the text as it stands in the editor, saved or not, filled in with a made-up order. */
export async function sendTestEmailAction(eventId: string, to: string, input: MessageText): Promise<ActionResult> {
  const read = readText(eventId, "email", input)
  if ("error" in read) return { ok: false, message: read.error! }
  const address = z.email().safeParse(typeof to === "string" ? to.trim() : "")
  if (!address.success) return { ok: false, message: "Enter a valid email address for the test." }
  const ctx = await requireBusiness()
  const creds = await getResendCredentials(ctx)
  if (!creds) return { ok: false, message: "Connect Resend in Settings first." }
  const { business } = ctx
  const email = renderEmail(read.text, sampleDetails(business.name, "email"), SAMPLE_ITEMS, {
    name: business.name,
    website: business.website ?? "",
    logoUrl: business.logo_url,
  })
  const result = await deliverEmail(ctx, creds, {
    event: read.event.id,
    orderId: null,
    to: address.data,
    subject: `[Test] ${email.subject}`,
    html: email.html,
    text: email.text,
    isTest: true,
  })
  refresh()
  if (!result) return { ok: false, message: "This test was already sent." }
  return result.ok ? { ok: true, message: `Test sent to ${address.data}.` } : { ok: false, message: result.error }
}

/** Sends the SMS as it stands in the editor to your own phone. It costs the same as a real one. */
export async function sendTestSmsAction(eventId: string, phone: string, input: MessageText): Promise<ActionResult> {
  const read = readText(eventId, "sms", input)
  if ("error" in read) return { ok: false, message: read.error! }
  const to = normalizeBdPhone(typeof phone === "string" ? phone : "")
  if (!to) return { ok: false, message: "Enter a Bangladeshi mobile number, like 01712345678." }
  const ctx = await requireBusiness()
  const token = await getGreenWebToken(ctx)
  if (!token) return { ok: false, message: "Connect Green Web in Settings first." }
  const result = await deliverSms(ctx, token, {
    event: read.event.id,
    orderId: null,
    phone: to,
    body: renderSms(read.text.body, sampleDetails(ctx.business.name, "sms")),
    isTest: true,
  })
  refresh()
  if (!result?.ok) return { ok: false, message: result?.error ?? "Could not send the SMS." }
  return { ok: true, message: `Test SMS sent to ${to}.` }
}

export async function resendSmsAction(messageId: string): Promise<ActionResult> {
  if (!z.uuid().safeParse(messageId).success) return { ok: false, message: "This SMS can't be sent again." }
  const result = await resendSms(await requireBusiness(), messageId)
  refresh()
  return result.ok ? { ok: true, message: "SMS sent." } : { ok: false, message: result.error }
}
