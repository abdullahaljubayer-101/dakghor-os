import type { Metadata } from "next"
import { Suspense } from "react"

import { MessageList } from "@/components/message-list"
import { PageHeader } from "@/components/stat-card"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"

export const metadata: Metadata = { title: "Message history" }

const SHOWN = 100

export default function MessageHistoryPage() {
  return (
    <>
      <PageHeader title="History" description={`The last ${SHOWN} messages that DakghorOS sent, and whether they arrived.`} />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <History />
      </Suspense>
    </>
  )
}

async function History() {
  const { supabase, business } = await requireBusiness()
  const { data: messages, error } = await supabase
    .from("messages")
    .select("*, orders(id, order_number)")
    .eq("business_id", business.id)
    .order("created_at", { ascending: false })
    .limit(SHOWN)
  if (error) throw error
  if (!messages.length) {
    return <p className="rounded-xl border bg-background px-6 py-14 text-center text-sm text-muted-foreground">Nothing was sent yet.</p>
  }
  return (
    <Card>
      <CardContent>
        <MessageList messages={messages} />
      </CardContent>
    </Card>
  )
}
