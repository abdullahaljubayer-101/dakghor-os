"use client"

import { Loader2Icon, PencilIcon, PlusIcon } from "lucide-react"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import type { FinanceEntryRow } from "@/lib/database.types"
import {
  ENTRY_KINDS,
  entryTitle,
  EXPENSE_CATEGORIES,
  hasProductCost,
  MANUAL_KINDS,
  needsPerson,
  todayDhaka,
  type Account,
} from "@/lib/finance"

import { deleteEntryAction, saveAutoEntryAction, saveEntryAction, type EntryInput } from "./actions"

type ManualKind = EntryInput["kind"]

export interface EntryFormOptions {
  accounts: Account[]
  partners: string[]
  startsOn: string
}

const HELP: Partial<Record<ManualKind, string>> = {
  expense: "Courier charges are recorded from the payouts, so don't add them here.",
  stock: "Buying products isn't a loss. Their cost counts when each one is sold.",
  dividend: "Shared-out profit. It leaves the fund but isn't an expense.",
  bonus: "Counted like a dividend, the same as in your sheet.",
  transfer: "Moves money between two people. The business total stays the same.",
  reserve: "Sets part of the money aside. It stays with whoever holds it.",
  investment: "Money a partner puts into the business.",
}

export function AddEntryButton(options: EntryFormOptions) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button onClick={() => setOpen(true)}>
        <PlusIcon />
        Add entry
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Add entry</DialogTitle>
            <DialogDescription>Money that came in, went out or moved.</DialogDescription>
          </DialogHeader>
          <EntryForm {...options} entry={null} onDone={() => setOpen(false)} />
        </DialogContent>
      </Dialog>
    </>
  )
}

export function EditEntryButton({ entry, ...options }: EntryFormOptions & { entry: FinanceEntryRow }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="ghost" size="icon-sm" onClick={() => setOpen(true)} aria-label={`Edit ${entryTitle(entry)}`}>
        <PencilIcon />
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{entry.auto ? entryTitle(entry) : "Edit entry"}</DialogTitle>
            <DialogDescription>
              {entry.auto ? `Recorded by DakghorOS${entry.note ? ` for ${entry.note}` : ""}.` : "Change or delete this entry."}
            </DialogDescription>
          </DialogHeader>
          {entry.auto ? (
            <AutoEntryForm {...options} entry={entry} onDone={() => setOpen(false)} />
          ) : (
            <EntryForm {...options} entry={entry} onDone={() => setOpen(false)} />
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}

const numberOrNaN = (text: string) => (text.trim() === "" ? NaN : Number(text))

function EntryForm({ accounts, partners, startsOn, entry, onDone }: EntryFormOptions & { entry: FinanceEntryRow | null; onDone: () => void }) {
  const [kind, setKind] = useState<ManualKind>((entry?.kind as ManualKind) ?? "expense")
  const [date, setDate] = useState(entry?.entry_date ?? todayDhaka())
  const [amount, setAmount] = useState(entry ? String(Math.abs(Number(entry.amount))) : "")
  const [accountId, setAccountId] = useState(entry?.account_id ?? accounts[0]?.id ?? "")
  const [toAccountId, setToAccountId] = useState(entry?.to_account_id ?? accounts[1]?.id ?? "")
  const [category, setCategory] = useState(entry?.category ?? EXPENSE_CATEGORIES[0])
  const [person, setPerson] = useState(entry?.person ?? partners[0] ?? "")
  const [productCost, setProductCost] = useState(entry?.product_cost != null ? String(entry.product_cost) : "")
  const [reverse, setReverse] = useState(Number(entry?.amount ?? 0) < 0)
  const [note, setNote] = useState(entry?.note ?? "")
  const [pending, start] = useTransition()

  function save(event: React.FormEvent) {
    event.preventDefault()
    start(async () => {
      const result = await saveEntryAction({
        id: entry?.id ?? null,
        kind,
        date,
        amount: numberOrNaN(amount),
        accountId: accountId || null,
        toAccountId: toAccountId || null,
        category,
        person: person || null,
        productCost: productCost.trim() === "" ? null : Number(productCost),
        reverse,
        note,
      })
      showResult(result)
      if (result.ok) onDone()
    })
  }

  const accountItems = accounts.map((a) => ({ value: a.id, label: a.name }))
  const flow = ENTRY_KINDS[kind].flow

  return (
    <form onSubmit={save} className="grid gap-4">
      <Choice
        label="Type"
        value={kind}
        onChange={(v) => {
          setKind(v as ManualKind)
          setReverse(false)
        }}
        items={MANUAL_KINDS.map((k) => ({ value: k, label: ENTRY_KINDS[k].label }))}
        hint={HELP[kind]}
      />
      {kind === "expense" && (
        <Choice label="Category" value={category} onChange={setCategory} items={EXPENSE_CATEGORIES.map((c) => ({ value: c, label: c }))} />
      )}
      {needsPerson(kind) && (
        <Choice
          label={kind === "investment" ? "From" : "Paid to"}
          value={person}
          onChange={setPerson}
          items={partners.map((p) => ({ value: p, label: p }))}
        />
      )}
      {kind === "reserve" && (
        <Choice
          label="Direction"
          value={reverse ? "out" : "in"}
          onChange={(v) => setReverse(v === "out")}
          items={[
            { value: "in", label: "Put in the reserve fund" },
            { value: "out", label: "Take from the reserve fund" },
          ]}
        />
      )}
      <div className="grid grid-cols-2 gap-3">
        <AmountField value={amount} onChange={setAmount} />
        <DateField value={date} onChange={setDate} min={startsOn} />
      </div>
      {hasProductCost(kind) && (
        <div className="grid gap-1.5">
          <Label htmlFor="entry-cost">Product cost (Tk)</Label>
          <Input
            id="entry-cost"
            type="number"
            inputMode="decimal"
            min={0}
            step="0.01"
            value={productCost}
            onChange={(e) => setProductCost(e.target.value)}
          />
          <p className="text-xs text-muted-foreground">What these products cost you. Left empty, the whole sale counts as profit.</p>
        </div>
      )}
      {kind !== "reserve" && (
        <div className={kind === "transfer" ? "grid grid-cols-2 gap-3" : "grid"}>
          <Choice
            label={kind === "transfer" ? "From" : flow === "in" || reverse ? "Money goes to" : "Paid from"}
            value={accountId}
            onChange={setAccountId}
            items={accountItems}
          />
          {kind === "transfer" && <Choice label="To" value={toAccountId} onChange={setToAccountId} items={accountItems} />}
        </div>
      )}
      {kind === "expense" && (
        <Label className="font-normal">
          <Checkbox checked={reverse} onCheckedChange={(v) => setReverse(v === true)} />
          This is money back, like a refund
        </Label>
      )}
      <NoteField value={note} onChange={setNote} />
      <FormButtons pending={pending} entryId={entry?.id} onDone={onDone} label={entry ? "Save" : "Add entry"} />
    </form>
  )
}

function AutoEntryForm({ accounts, startsOn, entry, onDone }: EntryFormOptions & { entry: FinanceEntryRow; onDone: () => void }) {
  const isPayout = entry.kind === "payout"
  const [date, setDate] = useState(entry.entry_date)
  const [amount, setAmount] = useState(String(Number(entry.amount)))
  const [accountId, setAccountId] = useState(entry.account_id ?? "")
  const [note, setNote] = useState(entry.note ?? "")
  const [pending, start] = useTransition()

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        start(async () => {
          const result = await saveAutoEntryAction({ id: entry.id, date, amount: numberOrNaN(amount), accountId, note })
          showResult(result)
          if (result.ok) onDone()
        })
      }}
      className="grid gap-4"
    >
      <div className="grid grid-cols-2 gap-3">
        <AmountField value={amount} onChange={setAmount} disabled={isPayout} />
        <DateField value={date} onChange={setDate} min={startsOn} disabled={isPayout} />
      </div>
      {isPayout && <p className="-mt-2 text-xs text-muted-foreground">The amount and date come from Steadfast.</p>}
      <Choice
        label={entry.kind === "order_refund" ? "Paid from" : "Money went to"}
        value={accountId}
        onChange={setAccountId}
        items={accounts.map((a) => ({ value: a.id, label: a.name }))}
      />
      <NoteField value={note} onChange={setNote} />
      <FormButtons pending={pending} entryId={isPayout ? undefined : entry.id} onDone={onDone} label="Save" />
    </form>
  )
}

function Choice({
  label,
  value,
  onChange,
  items,
  hint,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  items: { value: string; label: string }[]
  hint?: string
}) {
  return (
    <div className="grid gap-1.5">
      <Label>{label}</Label>
      <Select items={items} value={value} onValueChange={(v) => v && onChange(v as string)}>
        <SelectTrigger className="w-full" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}

function AmountField({ value, onChange, disabled }: { value: string; onChange: (v: string) => void; disabled?: boolean }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="entry-amount">Amount (Tk)</Label>
      <Input
        id="entry-amount"
        type="number"
        inputMode="decimal"
        min={0.01}
        step="0.01"
        required
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}

function DateField({ value, onChange, min, disabled }: { value: string; onChange: (v: string) => void; min: string; disabled?: boolean }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="entry-date">Date</Label>
      <Input
        id="entry-date"
        type="date"
        required
        min={min}
        max={todayDhaka()}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  )
}

function NoteField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="entry-note">Note (optional)</Label>
      <Input id="entry-note" maxLength={500} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

/** Save, cancel and (for a saved entry) delete, which asks once more. */
function FormButtons({ pending, entryId, onDone, label }: { pending: boolean; entryId?: string; onDone: () => void; label: string }) {
  const [asking, setAsking] = useState(false)
  const [deleting, startDelete] = useTransition()
  const busy = pending || deleting
  return (
    <div className="flex flex-wrap items-center justify-end gap-2">
      {entryId && (
        <Button
          type="button"
          variant="destructive"
          className="mr-auto"
          disabled={busy}
          onClick={() => {
            if (!asking) return setAsking(true)
            startDelete(async () => {
              const result = await deleteEntryAction(entryId)
              showResult(result)
              if (result.ok) onDone()
            })
          }}
        >
          {deleting && <Loader2Icon className="animate-spin" />}
          {asking ? "Yes, delete it" : "Delete"}
        </Button>
      )}
      <Button type="button" variant="ghost" onClick={onDone} disabled={busy}>
        Cancel
      </Button>
      <Button type="submit" disabled={busy}>
        {pending && <Loader2Icon className="animate-spin" />}
        {label}
      </Button>
    </div>
  )
}
