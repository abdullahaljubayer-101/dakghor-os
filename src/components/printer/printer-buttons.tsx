"use client"

import { BluetoothIcon, BluetoothOffIcon, Loader2Icon, PrinterIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import type { OrderRow } from "@/lib/database.types"
import { codAmount, orderItems } from "@/lib/orders"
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
    cod: codAmount(order),
    items: orderItems(order).map((i) => ({
      name: i.name,
      qty: i.quantity,
      price: Number.isInteger(i.total) ? String(i.total) : i.total.toFixed(2),
    })),
  }
}

export function PrintButton({
  order,
  company,
  size = "sm",
  label = "Print",
}: {
  order: OrderRow
  company: InvoiceCompany
  size?: "sm" | "default"
  label?: string
}) {
  const { print, printingId } = usePrinter()
  const busy = printingId === order.id
  return (
    <Button
      variant="outline"
      size={size}
      disabled={busy}
      onClick={(e) => {
        e.stopPropagation()
        void print(order.id, invoiceFromOrder(order), company)
      }}
    >
      {busy ? <Loader2Icon className="animate-spin" /> : <PrinterIcon />}
      {label}
    </Button>
  )
}
