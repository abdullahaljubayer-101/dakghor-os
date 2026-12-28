"use client"

import { Loader2Icon, TriangleAlertIcon } from "lucide-react"
import Link from "next/link"
import { useTransition } from "react"

import { showResult } from "@/components/action-result"
import { Button, buttonVariants } from "@/components/ui/button"
import { steadfastConsignmentUrl } from "@/lib/orders"
import { cn } from "@/lib/utils"

import { steadfastUpdatedAction } from "../edit-actions"

/** Shown until you say Steadfast has the new details: they can only be changed there by hand. */
export function SteadfastNotice({
  orderId,
  orderNumber,
  changes,
  consignmentId,
}: {
  orderId: string
  /** Given where the order isn't the page itself. */
  orderNumber?: string
  changes: { label: string; from: string; to: string }[]
  consignmentId: number | null
}) {
  const [pending, start] = useTransition()
  return (
    <div role="alert" className="grid gap-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
      <p className="flex items-center gap-2 font-medium">
        <TriangleAlertIcon className="size-4 shrink-0" />
        {orderNumber ? (
          <span>
            <Link href={`/orders/${orderId}`} className="underline underline-offset-4">
              {orderNumber}
            </Link>
            : change this in Steadfast too
          </span>
        ) : (
          "Change this in Steadfast too"
        )}
      </p>
      <ul className="grid gap-1">
        {changes.map((c) => (
          <li key={c.label}>
            {c.label}: <span className="line-through opacity-70">{c.from || "empty"}</span> → <strong>{c.to || "empty"}</strong>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {consignmentId && (
          <a
            href={steadfastConsignmentUrl(consignmentId)}
            target="_blank"
            rel="noreferrer"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
          >
            Open in Steadfast
          </a>
        )}
        <Button size="sm" disabled={pending} onClick={() => start(async () => showResult(await steadfastUpdatedAction(orderId)))}>
          {pending && <Loader2Icon className="animate-spin" />}
          I&apos;ve changed it
        </Button>
      </div>
    </div>
  )
}
