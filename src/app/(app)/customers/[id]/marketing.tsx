"use client"

import { Loader2Icon } from "lucide-react"
import { useTransition } from "react"

import { setMarketingAction } from "@/app/(app)/marketing/actions"
import { showResult } from "@/components/action-result"
import { Button } from "@/components/ui/button"

/** Stops marketing when a customer asks for it by phone or chat, or allows it again. */
export function MarketingButton({ channel, contact, stopped }: { channel: "email" | "sms"; contact: string; stopped: boolean }) {
  const [pending, start] = useTransition()
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={pending}
      onClick={() => start(async () => showResult(await setMarketingAction(channel, contact, stopped)))}
    >
      {pending && <Loader2Icon className="animate-spin" />}
      {stopped ? "Allow again" : "Stop"}
    </Button>
  )
}
