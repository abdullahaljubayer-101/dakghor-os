import { MailIcon, MessageSquareTextIcon } from "lucide-react"
import Link from "next/link"

import { ResendSms } from "@/components/resend-sms"
import type { MessageRow } from "@/lib/database.types"
import { eventLabel } from "@/lib/notifications/events"
import { cn } from "@/lib/utils"

const STATUS: Record<string, { label: string; style: string }> = {
  sending: { label: "Sending", style: "bg-zinc-100 text-zinc-600 ring-zinc-500/20" },
  sent: { label: "Sent", style: "bg-sky-50 text-sky-700 ring-sky-600/20" },
  delayed: { label: "Delayed", style: "bg-amber-50 text-amber-700 ring-amber-600/20" },
  delivered: { label: "Arrived", style: "bg-emerald-50 text-emerald-700 ring-emerald-600/20" },
  failed: { label: "Not sent", style: "bg-rose-50 text-rose-700 ring-rose-600/20" },
  bounced: { label: "Bounced", style: "bg-rose-50 text-rose-700 ring-rose-600/20" },
  complained: { label: "Marked as spam", style: "bg-rose-50 text-rose-700 ring-rose-600/20" },
}

const timeFmt = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Dhaka" })

export type ListedMessage = Pick<
  MessageRow,
  "id" | "order_id" | "event" | "channel" | "recipient" | "subject" | "body" | "status" | "error" | "is_test" | "created_at"
> & { orders?: { id: string; order_number: string } | null }

/** Messages with their result. Clicking one shows what was in it. */
export function MessageList({ messages }: { messages: ListedMessage[] }) {
  return (
    <ul className="divide-y">
      {messages.map((m) => {
        const Icon = m.channel === "email" ? MailIcon : MessageSquareTextIcon
        const status = STATUS[m.status] ?? { label: m.status, style: STATUS.sending.style }
        return (
          <li key={m.id} className="py-3 first:pt-0 last:pb-0">
            <details>
              <summary className="flex cursor-pointer list-none items-start gap-3 [&::-webkit-details-marker]:hidden">
                <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-label={m.channel === "email" ? "Email" : "SMS"} />
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
                  <span className="font-medium">{eventLabel(m.event)}</span>
                  {m.is_test && <span className="text-muted-foreground"> (test)</span>}
                  <span className="block text-xs text-muted-foreground">
                    {m.recipient} · {timeFmt.format(new Date(m.created_at))}
                  </span>
                  {m.error && <span className="block text-xs text-destructive">{m.error}</span>}
                </span>
                <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset", status.style)}>
                  {status.label}
                </span>
              </summary>
              <div className="mt-2 grid gap-2 rounded-lg bg-muted/50 p-3 text-xs [overflow-wrap:anywhere]">
                {m.subject && <p className="font-medium">{m.subject}</p>}
                <p className="whitespace-pre-wrap">{m.body}</p>
              </div>
            </details>
            {m.channel === "sms" && m.status === "failed" && m.order_id && !m.is_test && (
              <div className="mt-2 ml-7">
                <ResendSms id={m.id} />
              </div>
            )}
            {m.orders && (
              <Link href={`/orders/${m.orders.id}`} className="ml-7 text-xs text-muted-foreground underline underline-offset-4">
                Order {m.orders.order_number}
              </Link>
            )}
          </li>
        )
      })}
    </ul>
  )
}
