"use client"

import { Loader2Icon, PackageCheckIcon, PencilIcon, Trash2Icon } from "lucide-react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { ProductThumb } from "@/components/product-thumb"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { PurchaseListRow } from "@/lib/database.types"
import { todayDhaka, type Account } from "@/lib/finance"
import { productName } from "@/lib/inventory"
import { formatTaka } from "@/lib/orders"

import { deletePurchaseAction, payPurchaseAction, receivePurchaseAction } from "../../actions"
import type { PickProduct } from "../load-products"
import { PurchaseForm } from "../purchase-form"

interface Item {
  id: string
  product_id: string
  quantity: number
  received: number
  unit_cost: number
  product: { title: string; variant_title: string | null; image_url: string | null }
}

export function PurchaseView({
  purchase,
  items,
  payments,
  accounts,
  startsOn,
  options,
}: {
  purchase: PurchaseListRow
  items: Item[]
  payments: { id: string; day: string; amount: number; fund: string }[]
  accounts: Account[]
  startsOn: string
  options: { products: PickProduct[]; suppliers: string[] }
}) {
  const [editing, setEditing] = useState(false)
  const due = Math.round((purchase.total - purchase.paid) * 100) / 100

  if (editing) {
    return (
      <PurchaseForm
        {...options}
        purchase={{
          id: purchase.id,
          supplier: purchase.supplier,
          date: purchase.purchased_on,
          extraCost: purchase.extra_cost,
          note: purchase.note ?? "",
          items: items.map((i) => ({ productId: i.product_id, quantity: i.quantity, unitCost: i.unit_cost })),
        }}
        onDone={() => setEditing(false)}
      />
    )
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
      <Arrivals key={purchase.received} purchase={purchase} items={items} />
      <div className="grid gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Payment</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-4 text-sm">
            <dl className="grid gap-1.5">
              <Row label="Products" value={formatTaka(purchase.total - purchase.extra_cost)} />
              {purchase.extra_cost > 0 && <Row label="Shipping and other costs" value={formatTaka(purchase.extra_cost)} />}
              <Row label="Total" value={formatTaka(purchase.total)} />
              {payments.map((p) => (
                <Row key={p.id} label={`${p.day} · ${p.fund}`} value={formatTaka(p.amount)} />
              ))}
              <Row label={due < 0 ? "Paid too much" : "Still to pay"} value={formatTaka(Math.abs(due))} strong />
            </dl>
            {due > 0 && <PayForm key={purchase.paid} id={purchase.id} due={due} accounts={accounts} startsOn={startsOn} />}
            {payments.length > 0 && (
              <p className="text-xs text-muted-foreground">
                Correct a payment in the{" "}
                <Link href="/finance/cash-book?kind=stock" className="underline underline-offset-4">
                  cash book
                </Link>
                .
              </p>
            )}
          </CardContent>
        </Card>
        {purchase.received === 0 && <Manage id={purchase.id} canDelete={payments.length === 0} onEdit={() => setEditing(true)} />}
      </div>
    </div>
  )
}

function Arrivals({ purchase, items }: { purchase: PurchaseListRow; items: Item[] }) {
  const [counts, setCounts] = useState<Record<string, string>>(Object.fromEntries(items.map((i) => [i.id, String(i.quantity - i.received)])))
  const [pending, start] = useTransition()
  const open = items.some((i) => i.received < i.quantity)
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          Products · {purchase.received} of {purchase.pieces} arrived
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault()
            start(async () =>
              showResult(
                await receivePurchaseAction({
                  id: purchase.id,
                  lines: items.filter((i) => i.received < i.quantity).map((i) => ({ item_id: i.id, quantity: Number(counts[i.id]) })),
                }),
              ),
            )
          }}
        >
          {items.map((i) => (
            <div key={i.id} className="flex items-center gap-3 border-b pb-3 text-sm last:border-b-0">
              <ProductThumb url={i.product.image_url} />
              <div className="min-w-0 flex-1">
                <Link href={`/inventory/products/${i.product_id}`} className="font-medium hover:underline">
                  {productName(i.product)}
                </Link>
                <p className="text-muted-foreground">
                  {i.quantity} × {formatTaka(i.unit_cost)}
                  {i.received > 0 && ` · ${i.received} arrived`}
                </p>
              </div>
              {i.received < i.quantity && (
                <label className="grid w-24 gap-1 text-xs text-muted-foreground">
                  Arrived now
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={i.quantity - i.received}
                    step={1}
                    required
                    value={counts[i.id]}
                    onChange={(e) => setCounts({ ...counts, [i.id]: e.target.value })}
                  />
                </label>
              )}
            </div>
          ))}
          {open && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-sm text-xs text-muted-foreground">
                Adds them to the stock here and in Shopify. Each product&apos;s cost becomes the average of the pieces you had and the new ones.
              </p>
              <Button type="submit" disabled={pending}>
                {pending ? <Loader2Icon className="animate-spin" /> : <PackageCheckIcon />}
                Add to stock
              </Button>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  )
}

function PayForm({ id, due, accounts, startsOn }: { id: string; due: number; accounts: Account[]; startsOn: string }) {
  const [amount, setAmount] = useState(String(due))
  const [date, setDate] = useState(todayDhaka())
  const [accountId, setAccountId] = useState(accounts[0]?.id ?? "")
  const [pending, start] = useTransition()
  return (
    <form
      className="grid gap-3 border-t pt-4"
      onSubmit={(e) => {
        e.preventDefault()
        start(async () => showResult(await payPurchaseAction({ id, amount: amount.trim() === "" ? NaN : Number(amount), date, accountId, note: "" })))
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <div className="grid gap-1.5">
          <Label htmlFor="pay-amount">Amount (Tk)</Label>
          <Input id="pay-amount" type="number" inputMode="decimal" min={0.01} step="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="pay-date">Date</Label>
          <Input id="pay-date" type="date" required min={startsOn} max={todayDhaka()} value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label>Paid from</Label>
        <Select items={accounts.map((a) => ({ value: a.id, label: a.name }))} value={accountId} onValueChange={(v) => v && setAccountId(v as string)}>
          <SelectTrigger className="w-full" aria-label="Paid from">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {accounts.map((a) => (
              <SelectItem key={a.id} value={a.id}>
                {a.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <Button type="submit" variant="outline" disabled={pending}>
        {pending && <Loader2Icon className="animate-spin" />}
        Save payment
      </Button>
    </form>
  )
}

/** Before anything arrives, the purchase can still be changed or deleted. */
function Manage({ id, canDelete, onEdit }: { id: string; canDelete: boolean; onEdit: () => void }) {
  const router = useRouter()
  const [asking, setAsking] = useState(false)
  const [pending, start] = useTransition()
  return (
    <div className="flex flex-wrap justify-end gap-2">
      {canDelete && (
        <Button
          variant={asking ? "destructive" : "ghost"}
          size="sm"
          disabled={pending}
          onClick={() => {
            if (!asking) return setAsking(true)
            start(async () => {
              const result = await deletePurchaseAction(id)
              showResult(result)
              if (result.ok) router.push("/inventory/purchases")
            })
          }}
        >
          {pending ? <Loader2Icon className="animate-spin" /> : <Trash2Icon />}
          {asking ? "Really delete?" : "Delete"}
        </Button>
      )}
      <Button variant="outline" size="sm" onClick={onEdit}>
        <PencilIcon />
        Edit
      </Button>
    </div>
  )
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={strong ? "flex justify-between gap-4 border-t pt-1.5 font-semibold" : "flex justify-between gap-4"}>
      <dt className={strong ? "" : "text-muted-foreground"}>{label}</dt>
      <dd className="tabular-nums">{value}</dd>
    </div>
  )
}
