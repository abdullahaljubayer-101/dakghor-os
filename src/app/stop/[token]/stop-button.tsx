"use client"

import { CheckIcon, HeartIcon, Loader2Icon } from "lucide-react"
import { useState, useTransition } from "react"

import { Button } from "@/components/ui/button"

import { stopAction } from "./actions"

export function StopButton({ token, contact, stopped }: { token: string; contact: string; stopped: boolean }) {
  const [state, setState] = useState<"open" | "kept" | "stopped" | "failed">(stopped ? "stopped" : "open")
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
  if (state === "kept") {
    return (
      <div className="grid justify-items-center gap-2" role="status">
        <span className="grid size-10 place-items-center rounded-full bg-emerald-50 text-emerald-700">
          <HeartIcon className="size-5" />
        </span>
        <p className="text-lg font-semibold">ধন্যবাদ, আমাদের সাথেই থাকুন!</p>
        <p className="text-sm text-muted-foreground">নতুন প্রোডাক্ট আর অফারের খবর আগের মতোই পাবেন।</p>
        <p className="text-sm text-muted-foreground">Nothing changed. You still get our offers by SMS.</p>
      </div>
    )
  }
  return (
    <div className="grid gap-3">
      <p className="text-lg font-semibold">অফারের SMS বন্ধ করতে চান?</p>
      <div className="grid gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">
        <p>
          বন্ধ করলে নতুন প্রোডাক্ট, স্পেশাল অফার আর ডিসকাউন্টের খবর মিস করতে পারেন। বেশিরভাগ প্রোডাক্ট আমরা অল্প কয়েকটা আনি, তাই নতুনগুলো
          আসার পর দ্রুত স্টক আউট হয়ে যায়।
        </p>
        <p className="text-amber-900/80">You may miss new products and special offers. New ones often sell out soon after they arrive.</p>
      </div>
      <Button size="lg" disabled={pending} onClick={() => setState("kept")}>
        ঠিক আছে, চালু থাকুক / Keep them
      </Button>
      <Button
        size="lg"
        variant="outline"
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
      <p className="text-xs text-muted-foreground">
        বন্ধ করলে {contact} নম্বরে আর অফারের SMS যাবে না, তবে অর্ডারের SMS আগের মতোই পাবেন। Messages about your orders still arrive.
      </p>
      {state === "failed" && (
        <p role="alert" className="text-sm text-destructive">
          কাজ হয়নি, আবার চেষ্টা করুন। It didn&apos;t work, please try again.
        </p>
      )}
    </div>
  )
}
