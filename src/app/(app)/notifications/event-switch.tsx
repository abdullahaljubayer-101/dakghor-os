"use client"

import { useOptimistic, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { Switch } from "@/components/ui/switch"
import type { Channel } from "@/lib/notifications/events"

import { switchNotificationAction } from "./actions"

export function EventSwitch({
  event,
  channel,
  label,
  enabled,
  connected,
}: {
  event: string
  channel: Channel
  label: string
  enabled: boolean
  connected: boolean
}) {
  const [on, setOn] = useOptimistic(enabled)
  const [pending, start] = useTransition()
  return (
    <Switch
      aria-label={label}
      title={connected ? undefined : "Connect it in Settings first"}
      checked={on}
      disabled={(!connected && !on) || pending}
      onCheckedChange={(next) =>
        start(async () => {
          setOn(next)
          const result = await switchNotificationAction(event, channel, next)
          if (!result.ok) showResult(result)
        })
      }
    />
  )
}
