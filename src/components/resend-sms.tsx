"use client"

import { Loader2Icon, RotateCwIcon } from "lucide-react"
import { useTransition } from "react"

import { resendSmsAction } from "@/app/(app)/notifications/actions"
import { showResult } from "@/components/action-result"
import { Button } from "@/components/ui/button"

export function ResendSms({ id }: { id: string }) {
  const [pending, start] = useTransition()
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      disabled={pending}
      onClick={() => start(async () => showResult(await resendSmsAction(id)))}
    >
      {pending ? <Loader2Icon className="animate-spin" /> : <RotateCwIcon />}
      Send again
    </Button>
  )
}
