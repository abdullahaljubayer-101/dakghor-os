"use client"

import { RefreshCwIcon, TriangleAlertIcon } from "lucide-react"
import { useEffect } from "react"

import { Button } from "@/components/ui/button"
import { reportClientError } from "@/lib/report-error"

/** Shown instead of a blank page when something on a page fails. */
export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => reportClientError("boundary", error, { digest: error.digest }), [error])
  return (
    <div className="mx-auto grid max-w-md place-items-center gap-4 py-24 text-center">
      <span className="grid size-12 place-items-center rounded-full bg-amber-50 text-amber-700">
        <TriangleAlertIcon className="size-6" />
      </span>
      <div className="grid gap-1">
        <h1 className="text-lg font-semibold">This page couldn&apos;t load</h1>
        <p className="text-sm text-muted-foreground">
          Something went wrong while loading it. Trying again usually fixes it.
          {error.digest ? ` (Code ${error.digest})` : ""}
        </p>
      </div>
      <div className="flex gap-2">
        <Button onClick={reset}>Try again</Button>
        <Button variant="outline" onClick={() => location.reload()}>
          <RefreshCwIcon />
          Reload
        </Button>
      </div>
    </div>
  )
}
