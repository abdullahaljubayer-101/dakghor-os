import "server-only"

import { after } from "next/server"

import { getGreenWebToken, getResendCredentials, type BusinessContext } from "@/lib/dal"
import type { OrderEventRow, OrderRow } from "@/lib/database.types"
import { eachLimit } from "@/lib/each-limit"
import { orderItems } from "@/lib/orders"

import { findEvent, type Channel } from "./events"
import { deliverEmail } from "./messages"
import { orderDetails } from "./order-details"
import { renderEmail } from "./render"
import { deliverSms, isDaytime, smsText } from "./sms"

type OpenEvent = OrderEventRow & { orders: OrderRow | null }

const DAY = 24 * 60 * 60 * 1000

/** Which message a cancelled order gets. The same rules as note_order_events() in the database. */
export function cancelEvent(
  order: Pick<OrderRow, "sent_to_steadfast_at" | "steadfast_consignment_id">,
  steadfastStatus: string | null,
): "order_cancelled" | "parcel_returned" | "parcel_partial" {
  if (steadfastStatus === "partial_delivered") return "parcel_partial"
  const booked = Boolean(order.sent_to_steadfast_at || order.steadfast_consignment_id)
  // Steadfast never picked these up, so nothing is on its way back.
  return booked && !["in_review", "unknown"].includes(steadfastStatus ?? "") ? "parcel_returned" : "order_cancelled"
}

/** The emails DakghorOS sends itself. Shopify stays silent about these, or the customer would get two. */
export async function ownEmails(ctx: BusinessContext): Promise<Set<string>> {
  if (!ctx.business.resend_connected) return new Set()
  const { data, error } = await ctx.supabase
    .from("notification_settings")
    .select("event")
    .eq("business_id", ctx.business.id)
    .eq("channel", "email")
    .eq("enabled", true)
  if (error) throw error
  return new Set(data.map((s) => s.event))
}

/** The order may have moved on while a message waited for the morning. */
function stillTrue(event: string, { order_status: status, deleted_in_shopify_at }: OrderRow): boolean {
  if (deleted_in_shopify_at) return false
  switch (event) {
    case "order_hold":
      return status === "hold"
    case "order_sent":
      return status === "processing"
    case "order_changed":
      return ["pending", "hold", "processing"].includes(status)
    case "payment_received":
      return status !== "cancelled"
    case "order_complete":
      return status === "complete"
    case "order_cancelled":
    case "parcel_returned":
    case "parcel_partial":
      return status === "cancelled"
    default:
      return true
  }
}

/** Every payment and refund counts, but of two changes only the last one matters. */
const isMoney = (event: string) => event === "payment_received" || event === "refund_sent"

/**
 * Tells customers what happened to their orders. The database writes that down in order_events; this sends it.
 * Someone with an email address gets the email, and the SMS only when that fails or bounces. Without an address, or
 * with only the SMS switched on, it's the SMS, between 9 AM and 9 PM. Returns how many messages went out.
 */
export async function sendOrderMessages(ctx: BusinessContext): Promise<number> {
  const { data, error } = await ctx.supabase
    .from("order_events")
    .select("*, orders(*)")
    .eq("business_id", ctx.business.id)
    .is("handled_at", null)
    .order("created_at", { ascending: true })
    .limit(200)
  if (error) throw error
  const open = data as unknown as OpenEvent[]
  if (!open.length) return 0

  const [settings, sent, resend, greenWeb] = await Promise.all([
    ctx.supabase.from("notification_settings").select("event, channel, subject, body").eq("business_id", ctx.business.id).eq("enabled", true),
    ctx.supabase.from("messages").select("order_event_id, channel, status").in("order_event_id", open.map((e) => e.id)),
    getResendCredentials(ctx),
    getGreenWebToken(ctx),
  ])
  if (settings.error) throw settings.error
  if (sent.error) throw sent.error
  const setting = (event: string, channel: Channel) => settings.data.find((s) => s.event === event && s.channel === channel)
  const message = (id: string, channel: Channel) => sent.data.find((m) => m.order_event_id === id && m.channel === channel)
  const { business } = ctx
  let count = 0

  /** True when nothing is left to do for it. */
  async function handle(e: OpenEvent, i: number): Promise<boolean> {
    const event = findEvent(e.event)
    const order = e.orders
    if (!event || !order || Date.now() - new Date(e.created_at).getTime() > DAY) return true
    if (!stillTrue(e.event, order)) return true
    if (!isMoney(e.event) && open.some((x, n) => n > i && x.order_id === e.order_id && x.event === e.event)) return true
    if (message(e.id, "sms")) return true

    const byEmail = setting(e.event, "email")
    const bySms = setting(e.event, "sms")
    const email = message(e.id, "email")
    if (email) {
      if (email.status === "sending") return false // someone else is busy with it
      if (!["failed", "bounced"].includes(email.status)) return true
    } else if (byEmail && resend && event.email && order.email?.trim()) {
      const text = { subject: byEmail.subject ?? event.email.subject, body: byEmail.body ?? event.email.body }
      const mail = renderEmail(text, orderDetails(order, business.name, "email", e), orderItems(order), {
        name: business.name,
        website: business.website ?? "",
        logoUrl: business.logo_url,
      })
      const result = await deliverEmail(ctx, resend, {
        event: e.event,
        orderId: order.id,
        orderEventId: e.id,
        to: order.email.trim(),
        ...mail,
      })
      if (!result) return false
      if (result.ok) {
        count++
        return true
      }
    }

    if (!bySms || !greenWeb) return true
    if (!isDaytime()) return false // the sync comes back for it in the morning
    const result = await deliverSms(ctx, greenWeb, {
      event: e.event,
      orderId: order.id,
      orderEventId: e.id,
      phone: order.phone,
      body: smsText(ctx, bySms.body, e.event, order, e),
    })
    if (result?.ok) count++
    return result !== null
  }

  await eachLimit(open.map((e, i) => ({ e, i })), 3, async ({ e, i }) => {
    if (!(await handle(e, i))) return
    const { error: saveError } = await ctx.supabase.from("order_events").update({ handled_at: new Date().toISOString() }).eq("id", e.id)
    if (saveError) console.error("[order messages] could not save that it was handled", saveError)
  })
  return count
}

/**
 * Sends what this request changed once its answer is out, so nobody waits for an email or SMS. Call it before the
 * work: it runs after it, also when the work fails halfway. What goes wrong here is tried again by the sync.
 */
export function tellCustomers(ctx: BusinessContext) {
  after(async () => {
    try {
      await sendOrderMessages(ctx)
    } catch (e) {
      console.error("[order messages]", e)
    }
  })
}
