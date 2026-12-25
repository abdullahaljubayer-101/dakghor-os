"use client"

import { Loader2Icon } from "lucide-react"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import type { ProductRow } from "@/lib/database.types"
import { formatTaka } from "@/lib/orders"

import { changeStockAction } from "../actions"

type Kind = "count" | "damaged" | "lost"
const TITLES: Record<Kind, string> = { count: "Count the shelf", damaged: "Damaged products", lost: "Lost products" }

/** `waiting`: pieces in orders that aren't sent yet, so they still stand on the shelf. */
export function StockCard({ product, waiting }: { product: ProductRow; waiting: number }) {
  const [kind, setKind] = useState<Kind | null>(null)
  const shelf = product.stock + waiting
  return (
    <Card>
      <CardHeader>
        <CardTitle>Stock</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-4 text-sm">
        <dl className="grid gap-1.5">
          <Row label="Free to sell" value={product.stock} strong />
          <Row label="In orders to send" value={waiting} />
          <Row label="Should be on the shelf" value={shelf} />
          <Row label="Value at cost" value={product.cost === null ? "-" : formatTaka(Math.max(product.stock, 0) * product.cost)} />
        </dl>
        {product.status !== "deleted" && (
          <div className="grid grid-cols-3 gap-2">
            <Button variant="outline" size="sm" onClick={() => setKind("count")}>
              Count
            </Button>
            <Button variant="outline" size="sm" onClick={() => setKind("damaged")}>
              Damaged
            </Button>
            <Button variant="outline" size="sm" onClick={() => setKind("lost")}>
              Lost
            </Button>
          </div>
        )}
        <p className="text-xs text-muted-foreground">New products come in through a purchase, returned ones through Returns.</p>
        <Dialog open={kind !== null} onOpenChange={(open) => !open && setKind(null)}>
          <DialogContent className="sm:max-w-sm">
            {kind && <StockForm key={kind} kind={kind} product={product} waiting={waiting} onDone={() => setKind(null)} />}
          </DialogContent>
        </Dialog>
      </CardContent>
    </Card>
  )
}

function StockForm({ kind, product, waiting, onDone }: { kind: Kind; product: ProductRow; waiting: number; onDone: () => void }) {
  const shelf = product.stock + waiting
  const [value, setValue] = useState(kind === "count" ? String(shelf) : "1")
  const [note, setNote] = useState("")
  const [pending, start] = useTransition()
  const n = value.trim() === "" ? NaN : Number(value)

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => {
          const result = await changeStockAction({
            id: product.id,
            kind,
            quantity: kind === "count" ? n - waiting : n,
            seen: product.stock,
            note,
          })
          showResult(result)
          if (result.ok) onDone()
        })
      }}
    >
      <DialogHeader>
        <DialogTitle>{TITLES[kind]}</DialogTitle>
        <DialogDescription>
          {kind === "count"
            ? waiting
              ? `Count every piece you have, with the ${waiting} for orders you haven't sent yet.`
              : "Count every piece you have."
            : "They leave the stock, and their cost counts as a loss this month."}
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-1.5">
        <Label htmlFor="stock-n">{kind === "count" ? "Pieces on the shelf" : "How many"}</Label>
        <Input
          id="stock-n"
          type="number"
          inputMode="numeric"
          step={1}
          min={kind === "count" ? waiting : 1}
          required
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        {kind === "count" && n !== shelf && Number.isFinite(n) && (
          <p className="text-xs text-muted-foreground">
            {n > shelf ? `${n - shelf} more` : `${shelf - n} fewer`} than expected. A counted difference isn&apos;t a loss in the reports; use Damaged or Lost for that.
          </p>
        )}
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="stock-note">Note (optional)</Label>
        <Input id="stock-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onDone} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending && <Loader2Icon className="animate-spin" />}
          Save
        </Button>
      </div>
    </form>
  )
}

function Row({ label, value, strong }: { label: string; value: React.ReactNode; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className={strong ? "font-medium" : "text-muted-foreground"}>{label}</dt>
      <dd className={strong ? "text-lg font-semibold tabular-nums" : "tabular-nums"}>{value}</dd>
    </div>
  )
}
