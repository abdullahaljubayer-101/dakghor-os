"use client"

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import { toast } from "sonner"

import { buildTspl, connectBluetooth, type PrintSettings, type Transport } from "@/lib/printer/bluetooth"
import { renderInvoice, type InvoiceCompany, type InvoiceData } from "@/lib/printer/render"

// MP-58T on 50 x 80 mm stickers: the same settings the invoice-printer app used.
const SETTINGS: PrintSettings = {
  widthMm: 50,
  heightMm: 80,
  printHeightMm: 74,
  gapMm: 2,
  flip: false,
  density: 10,
  shiftMm: 0,
  headWidthMm: 48,
  marginLeftMm: 0.5,
  marginRightMm: 2.5,
  marginTopMm: 2.5,
  marginBottomMm: 3,
}

interface PrinterContextValue {
  supported: boolean
  printerName: string | null
  connecting: boolean
  printingId: string | null
  connect: () => Promise<void>
  disconnect: () => Promise<void>
  print: (id: string, invoice: InvoiceData, company: InvoiceCompany) => Promise<boolean>
}

const noopSubscribe = () => () => {}

const PrinterContext = createContext<PrinterContextValue | null>(null)

export function PrinterProvider({ children }: { children: ReactNode }) {
  // Web Bluetooth exists in Chrome on Mac, Windows, Android and ChromeOS, but not on iPhone/iPad.
  const supported = useSyncExternalStore(
    noopSubscribe,
    () => "bluetooth" in navigator,
    () => true,
  )
  const [printerName, setPrinterName] = useState<string | null>(null)
  const [connecting, setConnecting] = useState(false)
  const [printingId, setPrintingId] = useState<string | null>(null)
  const transport = useRef<Transport | null>(null)

  const connect = useCallback(async () => {
    if (!("bluetooth" in navigator)) {
      toast.error("This browser can't use Bluetooth printers. Use Google Chrome on a computer or Android phone.")
      return
    }
    setConnecting(true)
    try {
      await transport.current?.close().catch(() => {})
      const t = await connectBluetooth(() => {
        transport.current = null
        setPrinterName(null)
        toast.info("Printer disconnected.")
      })
      transport.current = t
      setPrinterName(t.name)
      toast.success(`Connected to ${t.name}.`)
    } catch (e) {
      // The user closing Chrome's device picker is not an error worth shouting about.
      if (e instanceof DOMException && e.name === "NotFoundError") return
      toast.error("Could not connect: " + (e instanceof Error ? e.message : String(e)))
    } finally {
      setConnecting(false)
    }
  }, [])

  const disconnect = useCallback(async () => {
    await transport.current?.close().catch(() => {})
    transport.current = null
    setPrinterName(null)
  }, [])

  const print = useCallback(async (id: string, invoice: InvoiceData, company: InvoiceCompany) => {
    if (!transport.current) {
      toast.error("Connect the printer first.")
      return false
    }
    setPrintingId(id)
    try {
      const canvas = renderInvoice(invoice, company, SETTINGS)
      await transport.current.write(buildTspl(canvas, SETTINGS))
      toast.success(`Printed ${invoice.invoice}.`)
      return true
    } catch (e) {
      toast.error("Print failed: " + (e instanceof Error ? e.message : String(e)))
      return false
    } finally {
      setPrintingId(null)
    }
  }, [])

  const value = useMemo(
    () => ({ supported, printerName, connecting, printingId, connect, disconnect, print }),
    [supported, printerName, connecting, printingId, connect, disconnect, print],
  )
  return <PrinterContext value={value}>{children}</PrinterContext>
}

export function usePrinter() {
  const ctx = useContext(PrinterContext)
  if (!ctx) throw new Error("usePrinter must be used inside PrinterProvider")
  return ctx
}
