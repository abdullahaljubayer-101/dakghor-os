"use client"

import { CheckIcon, Loader2Icon } from "lucide-react"
import { useState, useTransition } from "react"

import { Button } from "@/components/ui/button"

import { stopAction } from "./actions"

export function StopButton({ token, contact, stopped }: { token: string; contact: string; stopped: boolean }) {
  const [state, setState] = useState<"open" | "stopped" | "failed">(stopped ? "stopped" : "open")
  const [pending, start] = useTransition()

  if (state === "stopped") {
    return (
      <div className="grid justify-items-center gap-2" role="status">
        <span className="grid size-10 place-items-center rounded-full bg-emerald-50 text-emerald-700">
          <CheckIcon className="size-5" />
        </span>
        <p className="text-lg font-semibold">অফারের SMS বন্ধ করা হয়েছে</p>
        <p className="text-sm text-muted-foreground">
          {contact} নম্বরে আর অফারের SMS যাবে না। অর্ডার করলে শুধু অর্ডারের খবর পাবেন।
        </p>
        <p className="text-sm text-muted-foreground">You won&apos;t get marketing SMS any more, only messages about your orders.</p>
      </div>
    )
  }
  return (
    <div className="grid gap-3">
      <p className="text-lg font-semibold">অফারের SMS আর চান না?</p>
      <p className="text-sm text-muted-foreground">
        নিচের বাটনে চাপলে {contact} নম্বরে আর অফারের SMS যাবে না। অর্ডারের SMS আগের মতোই পাবেন।
      </p>
      <p className="text-sm text-muted-foreground">Press the button to stop marketing SMS. Messages about your orders still arrive.</p>
      <Button
        size="lg"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const ok = await stopAction(token).catch(() => false)
            setState(ok ? "stopped" : "failed")
          })
        }
      >
        {pending && <Loader2Icon className="animate-spin" />}
        SMS বন্ধ করুন / Stop SMS
      </Button>
      {state === "failed" && (
        <p role="alert" className="text-sm text-destructive">
          কাজ হয়নি, আবার চেষ্টা করুন। It didn&apos;t work, please try again.
        </p>
      )}
    </div>
  )
}
