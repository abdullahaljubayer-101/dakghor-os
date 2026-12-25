"use client"

import { Loader2Icon, PackageCheckIcon } from "lucide-react"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import type { OrderItem } from "@/lib/orders"

import { receiveReturnAction } from "../actions"

const COLUMNS = [
  { key: "good", label: "Good" },
  { key: "damaged", label: "Damaged" },
  { key: "lost", label: "Lost" },
] as const

/** The Received button: says what came back in the parcel, then the good ones go into stock again. */
export function ReceiveReturn({ orderId, orderNumber, items }: { orderId: string; orderNumber: string; items: OrderItem[] }) {
  const [open, setOpen] = useState(false)
  const [lines, setLines] = useState(items.map((i) => ({ good: i.quantity, damaged: 0, lost: 0 })))
  const [pending, start] = useTransition()
  const kept = items.map((item, i) => item.quantity - lines[i].good - lines[i].damaged - lines[i].lost)
  const tooMany = kept.some((k) => k < 0)
  const keptTotal = kept.reduce((t, k) => t + Math.max(k, 0), 0)

  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}>
        <PackageCheckIcon />
        Received
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault()
              start(async () => {
                const result = await receiveReturnAction({ orderId, lines })
                showResult(result)
                if (result.ok) setOpen(false)
              })
            }}
          >
            <DialogHeader>
              <DialogTitle>{orderNumber} came back</DialogTitle>
              <DialogDescription>Good products go back into stock. Damaged and lost ones count as a loss.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-3">
              {items.map((item, i) => (
                <fieldset key={i} className="grid gap-2 rounded-lg border p-3">
                  <legend className="sr-only">{item.name}</legend>
                  <p className="text-sm font-medium">
                    {item.name} <span className="font-normal text-muted-foreground">× {item.quantity}</span>
                  </p>
                  <div className="grid grid-cols-3 gap-2">
                    {COLUMNS.map((c) => (
                      <label key={c.key} className="grid gap-1 text-xs text-muted-foreground">
                        {c.label}
                        <Input
                          type="number"
                          inputMode="numeric"
                          min={0}
                          max={item.quantity}
                          step={1}
                          required
                          value={lines[i][c.key]}
                          onChange={(e) => setLines(lines.map((l, j) => (j === i ? { ...l, [c.key]: Number(e.target.value) } : l)))}
                        />
                      </label>
                    ))}
                  </div>
                  {kept[i] > 0 && <p className="text-xs text-muted-foreground">The customer kept {kept[i]}.</p>}
                  {kept[i] < 0 && <p className="text-xs text-destructive">That is more than the {item.quantity} in the parcel.</p>}
                </fieldset>
              ))}
            </div>
            {keptTotal > 0 && <p className="text-xs text-muted-foreground">The cost of products the customer kept counts against this order.</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={pending}>
                Cancel
              </Button>
              <Button type="submit" disabled={pending || tooMany}>
                {pending && <Loader2Icon className="animate-spin" />}
                Received
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
