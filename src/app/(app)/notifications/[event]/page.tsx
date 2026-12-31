import { ArrowLeftIcon } from "lucide-react"
import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { Suspense } from "react"

import { PageHeader } from "@/components/stat-card"
import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"
import { defaultText, findEvent, type Channel } from "@/lib/notifications/events"

import { TextEditor } from "./text-editor"

export const metadata: Metadata = { title: "Edit message" }

export default function NotificationPage({ params }: PageProps<"/notifications/[event]">) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6">
      <Link
        href="/notifications"
        className="flex w-fit items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeftIcon className="size-4" />
        All messages
      </Link>
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Editors params={params} />
      </Suspense>
    </div>
  )
}

async function Editors({ params }: { params: PageProps<"/notifications/[event]">["params"] }) {
  const event = findEvent((await params).event)
  if (!event) notFound()
  const { supabase, business, user } = await requireBusiness()
  const { data: settings, error } = await supabase
    .from("notification_settings")
    .select("channel, subject, body")
    .eq("business_id", business.id)
    .eq("event", event.id)
  if (error) throw error

  const editor = (channel: Channel) => {
    const own = settings.find((s) => s.channel === channel)
    const original = defaultText(event, channel)
    const text = { subject: own?.subject ?? original.subject, body: own?.body ?? original.body }
    return (
      <TextEditor
        // A new key after saving, so the editor starts from what is stored.
        key={`${event.id}:${channel}:${text.subject}:${text.body}`}
        eventId={event.id}
        channel={channel}
        text={text}
        shop={{ name: business.name, website: business.website ?? "", logoUrl: business.logo_url }}
        testTo={channel === "email" ? (user.email ?? "") : ""}
        ready={channel === "email" ? business.resend_connected : business.greenweb_connected}
      />
    )
  }

  return (
    <>
      <PageHeader title={event.label} description={event.when} />
      {event.email ? (
        editor("email")
      ) : (
        <p className="rounded-xl border bg-background px-4 py-3 text-sm text-muted-foreground">
          Shopify sends the email for this one, and it can&apos;t be switched off there. Change its text in Shopify under
          Settings → Notifications → Customer notifications → Order confirmation.
        </p>
      )}
      {editor("sms")}
    </>
  )
}
