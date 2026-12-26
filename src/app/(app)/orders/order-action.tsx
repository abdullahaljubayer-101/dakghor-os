"use client"

import { Loader2Icon, SendIcon } from "lucide-react"
import Link from "next/link"
import { useTransition } from "react"

import { showResult } from "@/components/action-result"
import { PrintButton } from "@/components/printer/printer-buttons"
import { Button } from "@/components/ui/button"
import type { OrderRow } from "@/lib/database.types"
import { isOldOrder } from "@/lib/orders"
import type { InvoiceCompany } from "@/lib/printer/render"

import { sendToSteadfastAction } from "./actions"

const dayFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Dhaka" })
const day = (value: string | null) => (value ? ` ${dayFmt.format(new Date(value))}` : "")

/** The one next step of an order: Send, then Print, then Reprint. A finished order says how it ended instead. */
export function OrderAction({
  order,
  company,
  steadfastConnected,
  disabled = false,
  size = "sm",
}: {
  order: OrderRow
  company: InvoiceCompany
  steadfastConnected: boolean
  /** While something else is being sent or synced. */
  disabled?: boolean
  size?: "sm" | "default"
}) {
  const [sending, startSending] = useTransition()

  if (order.order_status === "processing") return <PrintButton order={order} company={company} size={size} />

  if ((order.order_status === "pending" || order.order_status === "hold") && !order.steadfast_consignment_id) {
    return (
      <Button
        size={size}
        disabled={sending || disabled || !steadfastConnected}
        title={steadfastConnected ? `Send ${order.order_number} to Steadfast` : "Connect Steadfast in Settings first"}
        onClick={() =>
          startSending(async () => {
            try {
              showResult(await sendToSteadfastAction([order.id]))
            } catch {
              showResult({ ok: false, message: "Something went wrong. Check the order in Steadfast before you send it again." })
            }
          })
        }
      >
        {sending ? <Loader2Icon className="animate-spin" /> : <SendIcon />}
        {sending ? "Sending…" : "Send"}
      </Button>
    )
  }

  if (order.return_state === "waiting") {
    return (
      <Link href="/inventory/returns" className="text-xs font-medium whitespace-nowrap text-amber-700 underline-offset-4 hover:underline dark:text-amber-500">
        Coming back
      </Link>
    )
  }
  return <span className="text-xs whitespace-nowrap text-muted-foreground">{outcome(order)}</span>
}

function outcome(order: OrderRow): string {
  if (order.order_status === "complete") return `Delivered${day(order.delivered_at)}`
  if (order.order_status !== "cancelled") return "Already sent"
  if (order.return_state === "done") return `Returned${day(order.returned_at)}`
  if (isOldOrder(order)) return "Not delivered"
  return order.sent_to_steadfast_at || order.steadfast_consignment_id ? "Not delivered" : "Not sent"
}
