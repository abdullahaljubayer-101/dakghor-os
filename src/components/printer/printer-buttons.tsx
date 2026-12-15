"use client"

import { BluetoothIcon, BluetoothOffIcon, Loader2Icon, PrinterIcon } from "lucide-react"

import { useState, useTransition } from "react"

import { markPrintedAction } from "@/app/(app)/orders/actions"
import { Button } from "@/components/ui/button"
import type { OrderRow } from "@/lib/database.types"
import { courierCodAmount, orderItems } from "@/lib/orders"
import type { InvoiceCompany, InvoiceData } from "@/lib/printer/render"

import { usePrinter } from "./printer-provider"

export function ConnectPrinterButton() {
  const { supported, printerName, connecting, connect, disconnect } = usePrinter()

  if (printerName) {
    return (
      <Button variant="outline" onClick={disconnect} title="Disconnect printer">
        <BluetoothIcon className="text-emerald-600" />
        <span className="max-w-32 truncate">{printerName}</span>
      </Button>
    )
  }
  return (
    <Button
      variant="outline"
      onClick={connect}
      disabled={connecting}
      title={supported ? "Connect a Bluetooth printer" : "Bluetooth printing needs Chrome on a computer or Android"}
    >
      {connecting ? <Loader2Icon className="animate-spin" /> : supported ? <BluetoothIcon /> : <BluetoothOffIcon />}
      Connect printer
    </Button>
  )
}

export function invoiceFromOrder(order: OrderRow): InvoiceData {
  return {
    invoice: order.order_number,
    parcelId: order.steadfast_consignment_id ? String(order.steadfast_consignment_id) : "",
    trackingCode: order.steadfast_tracking_code ?? "",
    recipientName: order.customer_name,
    recipientPhone: order.phone,
    cod: courierCodAmount(order),
    items: orderItems(order).map((i) => ({
      name: i.name,
      qty: i.quantity,
      price: Number.isInteger(i.total) ? String(i.total) : i.total.toFixed(2),
    })),
  }
}

/** Print is only for Processing orders (sent to Steadfast). Once printed it reads "Reprint". */
export function PrintButton({
  order,
  company,
  size = "sm",
  suffix = "",
}: {
  order: OrderRow
  company: InvoiceCompany
  size?: "sm" | "default"
  /** e.g. " invoice" -> "Print invoice" / "Reprint invoice". */
  suffix?: string
}) {
  const { print, printingId } = usePrinter()
  const [printedHere, setPrintedHere] = useState(false)
  const [, startTransition] = useTransition()
  const busy = printingId === order.id
  const canPrint = order.order_status === "processing"
  const printed = printedHere || Boolean(order.printed_at)
  return (
    <Button
      variant="outline"
      size={size}
      disabled={busy || !canPrint}
      title={canPrint ? undefined : "Only Processing orders can be printed. Send the order to Steadfast first."}
      onClick={async (e) => {
        e.stopPropagation()
        const ok = await print(order.id, invoiceFromOrder(order), company)
        if (ok) {
          setPrintedHere(true)
          startTransition(() => markPrintedAction(order.id))
        }
      }}
    >
      {busy ? <Loader2Icon className="animate-spin" /> : <PrinterIcon />}
      {busy ? "Printing…" : (printed ? "Reprint" : "Print") + suffix}
    </Button>
  )
}
