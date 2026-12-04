"use client"

import { Loader2Icon, RefreshCwIcon } from "lucide-react"
import { useTransition } from "react"
import { toast } from "sonner"

import { showResult } from "@/components/action-result"
import { Button } from "@/components/ui/button"

import { syncOrderStatusAction } from "../orders/actions"

/** The same Sync Order Status as on Orders: it checks deliveries and Steadfast payouts. */
export function SyncButton({ disabled }: { disabled?: boolean }) {
  const [pending, start] = useTransition()
  return (
    <Button
      variant="outline"
      disabled={pending || disabled}
      title={disabled ? "Connect Shopify and Steadfast in Settings first" : "Checks deliveries and new Steadfast payouts"}
      onClick={() =>
        start(async () => {
          const id = toast.info("Syncing order status", {
            description: "Checking deliveries and Steadfast payouts. This can take a few minutes. Do not close the tab.",
            duration: Infinity,
            closeButton: false,
          })
          try {
            showResult(await syncOrderStatusAction())
          } catch {
            showResult({ ok: false, message: "Something went wrong. Please try again." })
          } finally {
            toast.dismiss(id)
          }
        })
      }
    >
      {pending ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
      {pending ? "Syncing…" : "Sync Order Status"}
    </Button>
  )
}
