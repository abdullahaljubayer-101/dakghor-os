import "server-only"

import { after } from "next/server"

import { getGreenWebToken, type BusinessContext } from "@/lib/dal"
import type { OrderEventRow, OrderRow } from "@/lib/database.types"
import { eachLimit } from "@/lib/each-limit"
import { GreenWebError, sendSms } from "@/lib/integrations/greenweb"
import { LIVE_SOURCES, normalizeBdPhone } from "@/lib/orders"

import { findEvent } from "./events"
import { orderDetails } from "./order-details"
import { renderSms } from "./render"

type Result = { ok: true } | { ok: false; error: string }

const MINUTE = 60_000
const DAY = 24 * 60 * MINUTE
const NO_ANSWER = "Nobody knows if this one was sent, because DakghorOS stopped in the middle. Ask the customer before you send it again."

const ALREADY_THERE = "23505"

/** Sends the SMS of a history row and writes down how it went. */
async function sendRow(ctx: BusinessContext, token: string, row: { id: string; to: string; body: string }): Promise<Result> {
  let error: string | null = null
  try {
    await sendSms(token, row.to, row.body)
  } catch (e) {
    error = e instanceof GreenWebError ? e.message : "Could not send the SMS."
    if (!(e instanceof GreenWebError)) console.error("[sms]", e)
  }
  const { error: saveError } = await ctx.supabase
    .from("messages")
    .update({ status: error ? "failed" : "sent", error })
    .eq("id", row.id)
  if (saveError) console.error("[sms] could not save the result", saveError)
  return error ? { ok: false, error } : { ok: true }
}

const NO_PHONE = "The order has no Bangladeshi mobile number. Correct it on the order, then send it again."

/** Sends one SMS and keeps it in the history, also when it fails. Null when the customer already got this one. */
export async function deliverSms(
  ctx: BusinessContext,
  token: string,
  message: { event: string; orderId: string | null; orderEventId?: string; phone: string; body: string; isTest?: boolean },
): Promise<Result | null> {
  const to = normalizeBdPhone(message.phone)
  const { data: row, error } = await ctx.supabase
    .from("messages")
    .insert({
      business_id: ctx.business.id,
      order_id: message.orderId,
      order_event_id: message.orderEventId ?? null,
      event: message.event,
      channel: "sms",
      recipient: to ?? (message.phone.trim() || "No phone number"),
      body: message.body,
      is_test: message.isTest ?? false,
      ...(to ? {} : { status: "failed", error: NO_PHONE }),
    })
    .select("id")
    .single()
  if (error) return error.code === ALREADY_THERE ? null : { ok: false, error: error.message }
  return to ? sendRow(ctx, token, { id: row.id, to, body: message.body }) : { ok: false, error: NO_PHONE }
}

/** The text of an SMS about an order: yours, or the built-in one. */
export const smsText = (
  ctx: BusinessContext,
  own: string | null | undefined,
  eventId: string,
  order: OrderRow,
  about?: Pick<OrderEventRow, "event" | "amount"> | null,
) => renderSms(own ?? findEvent(eventId)!.sms, orderDetails(order, ctx.business.name, "sms", about))

/** 9 AM to 9 PM in Bangladesh. Outside it, only the customer who just placed an order gets an SMS. */
export function isDaytime(now = new Date()): boolean {
  const hour = (now.getUTCHours() + 6) % 24
  return hour >= 9 && hour < 21
}

/**
 * Tells the customers of new orders that their order came in. Every new order goes through here right away, and the
 * sync comes back for any that was missed. Orders older than a day, or from before the switch was turned on, get
 * nothing. A missed order isn't texted at night: that waits for the morning.
 */
export async function sendOrderPlacedSms(ctx: BusinessContext, orderIds?: string[]): Promise<number> {
  if (orderIds && !orderIds.length) return 0
  const { data: setting, error } = await ctx.supabase
    .from("notification_settings")
    .select("enabled_at, body")
    .eq("business_id", ctx.business.id)
    .eq("event", "order_placed")
    .eq("channel", "sms")
    .eq("enabled", true)
    .maybeSingle()
  if (error) throw error
  if (!setting?.enabled_at) return 0
  const token = await getGreenWebToken(ctx)
  if (!token) return 0

  const now = new Date()
  const reach = isDaytime(now) ? DAY : 30 * MINUTE
  const since = new Date(Math.max(now.getTime() - reach, new Date(setting.enabled_at).getTime())).toISOString()
  let query = ctx.supabase
    .from("orders")
    .select("*")
    .eq("business_id", ctx.business.id)
    .in("source", LIVE_SOURCES)
    .neq("order_status", "cancelled")
    .is("deleted_in_shopify_at", null)
    .gte("shopify_created_at", since)
  if (orderIds) query = query.in("id", orderIds)
  const { data: orders, error: ordersError } = await query
  if (ordersError) throw ordersError
  if (!orders.length) return 0

  const { data: told, error: toldError } = await ctx.supabase
    .from("messages")
    .select("order_id")
    .eq("event", "order_placed")
    .eq("channel", "sms")
    .eq("is_test", false)
    .in("order_id", orders.map((o) => o.id))
  if (toldError) throw toldError
  const done = new Set(told.map((m) => m.order_id))

  let sent = 0
  await eachLimit(orders.filter((o) => !done.has(o.id)), 3, async (order) => {
    const result = await deliverSms(ctx, token, {
      event: "order_placed",
      orderId: order.id,
      phone: order.phone,
      body: smsText(ctx, setting.body, "order_placed", order),
    })
    if (result?.ok) sent++
  })
  return sent
}

/** Sends them once the answer is out, so neither Shopify nor you wait for Green Web. */
export function textNewOrders(ctx: BusinessContext, orderIds: string[]) {
  if (!orderIds.length) return
  after(async () => {
    try {
      await sendOrderPlacedSms(ctx, orderIds)
    } catch (e) {
      console.error("[sms] new orders", e) // the sync tries again
    }
  })
}

/** For the sync: the orders that were missed, and messages that never got a result. */
export async function catchUpSms(ctx: BusinessContext): Promise<number> {
  const { error } = await ctx.supabase
    .from("messages")
    .update({ status: "failed", error: NO_ANSWER })
    .eq("business_id", ctx.business.id)
    .eq("status", "sending")
    .lt("updated_at", new Date(Date.now() - 10 * MINUTE).toISOString())
  if (error) throw error
  return sendOrderPlacedSms(ctx)
}

/** Sends a failed SMS again, with the order as it is now: the phone number may have been corrected. */
export async function resendSms(ctx: BusinessContext, messageId: string): Promise<Result> {
  const { data: message, error } = await ctx.supabase
    .from("messages")
    .select("id, event, orders(*), order_events(event, amount)")
    .eq("business_id", ctx.business.id)
    .eq("id", messageId)
    .eq("channel", "sms")
    .eq("status", "failed")
    .eq("is_test", false)
    .maybeSingle()
  if (error) return { ok: false, error: error.message }
  const order = message?.orders as OrderRow | null | undefined
  if (!message || !order || !findEvent(message.event)) return { ok: false, error: "This SMS can't be sent again." }
  const to = normalizeBdPhone(order.phone)
  if (!to) return { ok: false, error: NO_PHONE }
  const token = await getGreenWebToken(ctx)
  if (!token) return { ok: false, error: "Connect Green Web in Settings first." }

  const { data: setting, error: settingError } = await ctx.supabase
    .from("notification_settings")
    .select("body")
    .eq("business_id", ctx.business.id)
    .eq("event", message.event)
    .eq("channel", "sms")
    .maybeSingle()
  if (settingError) return { ok: false, error: settingError.message }
  const body = smsText(ctx, setting?.body, message.event, order, message.order_events)

  // Only one click can take it, so a double click doesn't send it twice.
  const { data: taken, error: takeError } = await ctx.supabase
    .from("messages")
    .update({ status: "sending", error: null, recipient: to, body })
    .eq("id", message.id)
    .eq("status", "failed")
    .select("id")
  if (takeError) return { ok: false, error: takeError.message }
  if (!taken.length) return { ok: false, error: "This SMS is already being sent." }
  return sendRow(ctx, token, { id: message.id, to, body })
}
