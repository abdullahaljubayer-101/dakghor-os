import type { Metadata } from "next"
import Link from "next/link"
import { Suspense } from "react"

import { PageHeader } from "@/components/stat-card"
import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"
import { CHANNELS, EVENTS, type Channel } from "@/lib/notifications/events"

import { EventSwitch } from "./event-switch"
import { SmsBalance } from "./sms-balance"

export const metadata: Metadata = { title: "Notifications" }

export default function NotificationsPage() {
  return (
    <>
      <PageHeader title="Order messages" description="What your customers hear from you, and when. Email and SMS have their own switch." />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Events />
      </Suspense>
    </>
  )
}

const GRID = "grid grid-cols-[minmax(0,1fr)_4.5rem_4.5rem] items-center gap-x-2 px-4 sm:grid-cols-[minmax(0,1fr)_7rem_7rem]"

async function Events() {
  const { supabase, business } = await requireBusiness()
  const { data: settings, error } = await supabase
    .from("notification_settings")
    .select("event, channel, enabled, body")
    .eq("business_id", business.id)
  if (error) throw error
  const setting = (event: string, channel: Channel) => settings.find((s) => s.event === event && s.channel === channel)

  return (
    <div className="grid gap-4">
      {!business.resend_connected && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Emails need Resend.{" "}
          <Link href="/settings?tab=integrations" className="font-medium underline underline-offset-4">
            Connect it in Settings
          </Link>{" "}
          to switch one on.
        </p>
      )}
      {business.greenweb_connected ? (
        <Suspense fallback={<Skeleton className="h-5 w-72" />}>
          <SmsBalance />
        </Suspense>
      ) : (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          SMS need Green Web.{" "}
          <Link href="/settings?tab=integrations" className="font-medium underline underline-offset-4">
            Connect it in Settings
          </Link>{" "}
          to switch one on.
        </p>
      )}
      <div className="grid gap-1 text-sm text-muted-foreground">
        <p>
          With both switches on, a customer gets the email. The SMS goes to customers without an email address, and when the
          email doesn&apos;t arrive. Only &quot;Order placed&quot; always sends its SMS.
        </p>
        <p>SMS go out from 9 AM to 9 PM and wait for the morning otherwise. Only &quot;Order placed&quot; doesn&apos;t wait.</p>
        <p>While an email is switched off here, Shopify keeps sending its own one if it has one.</p>
      </div>
      <div className="overflow-hidden rounded-xl border bg-background">
        <div className={`${GRID} border-b bg-muted/40 py-2 text-xs font-medium text-muted-foreground`}>
          <span>When</span>
          <span className="text-center">Email</span>
          <span className="text-center">SMS</span>
        </div>
        {EVENTS.map((event) => (
          <div key={event.id} className={`${GRID} border-b py-3 last:border-b-0`}>
            <div className="min-w-0">
              <Link href={`/notifications/${event.id}`} className="font-medium underline-offset-4 hover:underline">
                {event.label}
              </Link>
              <p className="text-sm text-muted-foreground">{event.when}</p>
              <Link
                href={`/notifications/${event.id}`}
                aria-label={`Edit the text of "${event.label}"`}
                className="text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground"
              >
                Edit text
              </Link>
              {CHANNELS.some((c) => setting(event.id, c)?.body) && <span className="text-xs text-muted-foreground"> · changed by you</span>}
            </div>
            {CHANNELS.map((channel) => (
              <div key={channel} className="flex justify-center text-center">
                {channel === "email" && !event.email ? (
                  <span className="text-xs text-muted-foreground">Sent by Shopify, always on</span>
                ) : (
                  <EventSwitch
                    event={event.id}
                    channel={channel}
                    label={`${channel === "email" ? "Email" : "SMS"}: ${event.label}`}
                    enabled={setting(event.id, channel)?.enabled ?? false}
                    connected={channel === "email" ? business.resend_connected : business.greenweb_connected}
                  />
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  )
}
