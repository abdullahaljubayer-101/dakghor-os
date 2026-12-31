import type { Metadata } from "next"
import { Suspense } from "react"

import { jobContext } from "@/lib/jobs/context"

import { StopButton } from "./stop-button"

export const metadata: Metadata = { title: { absolute: "SMS বন্ধ করুন" } }

/** Where the link in a marketing SMS goes. Opening it changes nothing: phones open links by themselves to show a preview. */
export default function StopPage({ params }: PageProps<"/stop/[token]">) {
  return (
    <main className="grid min-h-dvh place-items-center bg-muted/40 p-4">
      <div className="grid w-full max-w-sm gap-4 rounded-2xl border bg-background p-6 text-center shadow-xs">
        <Suspense fallback={<div className="h-56" />}>
          <Stop params={params} />
        </Suspense>
      </div>
    </main>
  )
}

async function Stop({ params }: { params: PageProps<"/stop/[token]">["params"] }) {
  const { token } = await params
  const { supabase, business } = await jobContext()
  const { data: contact, error } = await supabase
    .from("marketing_contacts")
    .select("channel, contact, stopped_at")
    .eq("business_id", business.id)
    .eq("token", token)
    .maybeSingle()
  if (error) throw error

  return (
    <>
      {business.logo_url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={business.logo_url} alt="" width={64} height={64} className="mx-auto size-16 rounded-xl object-cover" />
      )}
      <p className="font-semibold">{business.name}</p>
      {contact ? (
        <StopButton
          token={token}
          stopped={Boolean(contact.stopped_at)}
          // Only the last digits: someone else may have opened this link.
          contact={contact.channel === "sms" ? `•••• ${contact.contact.slice(-3)}` : contact.contact.replace(/^(.).*(@.*)$/, "$1••••$2")}
        />
      ) : (
        <div className="grid gap-1 text-sm">
          <p>এই লিংকটি আর কাজ করছে না।</p>
          <p className="text-muted-foreground">This link doesn&apos;t work any more.</p>
        </div>
      )}
    </>
  )
}
