"use client"

import { ExternalLinkIcon, Loader2Icon, PencilIcon, PlusIcon, PowerIcon, Trash2Icon } from "lucide-react"
import { useState, useTransition } from "react"

import { showResult } from "@/components/action-result"
import { CollectionPicker } from "@/components/collection-picker"
import { CopyButton } from "@/components/copy-button"
import { Button, buttonVariants } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { codeStatus, fromDhakaInput, toDhakaInput, type Discount } from "@/lib/discounts"
import { formatTaka } from "@/lib/orders"
import { cn } from "@/lib/utils"

import { changeDiscountAction, saveDiscountAction } from "./actions"

interface Collection {
  id: number
  title: string
}

const STYLES: Record<Discount["status"], string> = {
  active: "bg-emerald-50 text-emerald-700 ring-emerald-600/20",
  scheduled: "bg-sky-50 text-sky-700 ring-sky-600/20",
  used_up: "bg-amber-50 text-amber-700 ring-amber-600/20",
  expired: "bg-zinc-100 text-zinc-600 ring-zinc-500/20",
}

export function DiscountsView({ discounts, collections, store }: { discounts: Discount[]; collections: Collection[]; store: string }) {
  const [editing, setEditing] = useState<Discount | "new" | null>(null)
  const [asking, setAsking] = useState<{ discount: Discount; what: "Activate" | "Deactivate" | "Delete" } | null>(null)
  const sorted = [...discounts].sort((a, b) => Number(b.status === "active") - Number(a.status === "active"))

  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-3">
      <div className="overflow-hidden rounded-xl border bg-background">
        <div className="flex min-h-12 items-center justify-between gap-2 border-b px-4 py-2">
          <h2 className="text-base font-semibold">
            {discounts.length} discount{discounts.length === 1 ? "" : "s"}
          </h2>
          <Button size="sm" onClick={() => setEditing("new")}>
            <PlusIcon />
            Add discount
          </Button>
        </div>
        {sorted.length === 0 ? (
          <p className="px-6 py-14 text-center text-sm text-muted-foreground">No discounts yet.</p>
        ) : (
          <ul className="divide-y">
            {sorted.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1 basis-60">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className={cn("font-medium", !d.automatic && "font-mono")}>{d.automatic ? d.title : d.codes.join(", ") || d.title}</span>
                    {!d.automatic && d.codes.length === 1 && <CopyButton value={d.codes[0]} label="code" />}
                    <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset", STYLES[d.status])}>
                      {codeStatus({ code: d.title, status: d.status, summary: d.summary, startsAt: d.startsAt, endsAt: d.endsAt })}
                    </span>
                  </div>
                  <p className="mt-0.5 text-muted-foreground">
                    {d.summary?.replaceAll("Free shipping", "Free delivery").replace(" • For all countries", "") ?? `Made by ${d.app}`}
                  </p>
                </div>
                <p className="text-muted-foreground tabular-nums">
                  Used {d.used}
                  {d.usageLimit ? ` of ${d.usageLimit}` : ""} time{d.used === 1 && !d.usageLimit ? "" : "s"}
                  {d.automatic && <span className="block text-xs">Automatic, no code</span>}
                </p>
                <div className="flex gap-1">
                  {d.special ? (
                    <a
                      href={`https://admin.shopify.com/store/${store}/discounts/${d.id.split("/").pop()}`}
                      target="_blank"
                      rel="noreferrer"
                      title={d.app ? `Its rules are in ${d.app}` : "It has a rule that can only be changed in Shopify"}
                      className={buttonVariants({ size: "sm", variant: "ghost" })}
                    >
                      <ExternalLinkIcon />
                      Shopify
                    </a>
                  ) : (
                    <Button size="sm" variant="ghost" onClick={() => setEditing(d)}>
                      <PencilIcon />
                      Edit
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setAsking({ discount: d, what: d.status === "expired" || d.status === "scheduled" ? "Activate" : "Deactivate" })}>
                    <PowerIcon />
                    {d.status === "expired" || d.status === "scheduled" ? "Turn on" : "Turn off"}
                  </Button>
                  <Button size="icon" variant="ghost" aria-label={`Delete ${d.title}`} onClick={() => setAsking({ discount: d, what: "Delete" })}>
                    <Trash2Icon />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
      <Dialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)}>
        {editing && (
          <DiscountForm
            key={editing === "new" ? "new" : editing.id}
            discount={editing === "new" ? null : editing}
            collections={collections}
            onClose={() => setEditing(null)}
          />
        )}
      </Dialog>
      <Dialog open={asking !== null} onOpenChange={(open) => !open && setAsking(null)}>
        {asking && <Confirm {...asking} onClose={() => setAsking(null)} />}
      </Dialog>
    </section>
  )
}

function Confirm({ discount, what, onClose }: { discount: Discount; what: "Activate" | "Deactivate" | "Delete"; onClose: () => void }) {
  const [pending, start] = useTransition()
  const text = {
    Activate: { button: "Turn on", note: "Customers can use it from now on, until you turn it off." },
    Deactivate: { button: "Turn off", note: "Customers can't use it from now on. You can turn it on again later." },
    Delete: { button: "Delete", note: "It is deleted in Shopify too. This can't be undone. Orders that used it keep their discount." },
  }[what]
  return (
    <DialogContent>
      <DialogHeader>
        <DialogTitle>
          {text.button} {discount.title}?
        </DialogTitle>
        <DialogDescription>{text.note}</DialogDescription>
      </DialogHeader>
      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button
          variant={what === "Delete" ? "destructive" : "default"}
          disabled={pending}
          onClick={() =>
            start(async () => {
              const result = await changeDiscountAction(discount.id, what)
              showResult(result)
              if (result.ok) onClose()
            })
          }
        >
          {pending && <Loader2Icon className="animate-spin" />}
          {text.button}
        </Button>
      </div>
    </DialogContent>
  )
}

const KINDS = [
  { value: "percent", label: "Percentage" },
  { value: "amount", label: "Taka off" },
  { value: "delivery", label: "Free delivery" },
] as const
const text = (n: number | null | undefined) => (n == null ? "" : String(n))
const number = (v: string) => (v.trim() === "" ? null : Number(v))

function DiscountForm({ discount: d, collections, onClose }: { discount: Discount | null; collections: Collection[]; onClose: () => void }) {
  const [automatic, setAutomatic] = useState(d?.automatic ?? false)
  const [name, setName] = useState(d ? (d.automatic ? d.title : d.codes[0]) : "")
  const [kind, setKind] = useState<(typeof KINDS)[number]["value"]>(d?.type === "delivery" ? "delivery" : d?.amount != null ? "amount" : "percent")
  const [value, setValue] = useState(text(d?.percent ?? d?.amount))
  const [minAmount, setMinAmount] = useState(text(d?.minAmount))
  const [minQuantity, setMinQuantity] = useState(text(d?.minQuantity))
  const [usageLimit, setUsageLimit] = useState(text(d?.usageLimit))
  const [oncePerCustomer, setOncePerCustomer] = useState(d?.oncePerCustomer ?? false)
  const [startsAt, setStartsAt] = useState(() => toDhakaInput(d?.startsAt ?? new Date().toISOString()))
  const [endsAt, setEndsAt] = useState(d?.endsAt ? toDhakaInput(d.endsAt) : "")
  const [combines, setCombines] = useState(d?.combines ?? { order: false, product: false, delivery: false })
  const [picked, setPicked] = useState(d?.collections.map((c) => c.id) ?? [])
  const [pending, start] = useTransition()
  // Shopify can't turn an amount into free delivery, or a code into an automatic discount.
  const kinds = KINDS.filter((k) => !d || (k.value === "delivery") === (d.type === "delivery"))

  // An untouched date keeps its seconds.
  const date = (input: string, old: string | null | undefined) => (old && toDhakaInput(old) === input ? new Date(old).toISOString() : fromDhakaInput(input))

  return (
    <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl">
      <form
        className="grid grid-cols-[minmax(0,1fr)] gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          start(async () => {
            const result = await saveDiscountAction({
              id: d?.id ?? null,
              automatic,
              name: automatic ? name : name.trim(),
              kind,
              value: kind === "delivery" ? 0 : Number(value),
              minAmount: number(minAmount),
              minQuantity: number(minQuantity),
              usageLimit: automatic ? null : number(usageLimit),
              oncePerCustomer: !automatic && oncePerCustomer,
              startsAt: date(startsAt, d?.startsAt),
              endsAt: endsAt ? date(endsAt, d?.endsAt) : null,
              combines: { ...combines, delivery: kind !== "delivery" && combines.delivery },
              collectionIds: kind === "delivery" ? [] : picked,
            })
            showResult(result)
            if (result.ok) onClose()
          })
        }}
      >
        <DialogHeader>
          <DialogTitle>{d ? `Edit ${d.title}` : "Add discount"}</DialogTitle>
          <DialogDescription>It changes in Shopify right away, and works on the website and for orders you make here.</DialogDescription>
        </DialogHeader>
        {!d && (
          <Choice
            label="How it works"
            items={[
              { value: "code", label: "With a code" },
              { value: "automatic", label: "By itself" },
            ]}
            value={automatic ? "automatic" : "code"}
            onChange={(v) => setAutomatic(v === "automatic")}
          />
        )}
        <Choice label="What it gives" items={kinds} value={kind} onChange={(v) => setKind(v as typeof kind)} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Text
            id="d-name"
            label={automatic ? "Name" : "Code"}
            value={name}
            onChange={(v) => setName(automatic ? v : v.toUpperCase())}
            required
            maxLength={100}
            hint={automatic ? "Customers see this in the cart." : "What customers type at checkout."}
          />
          {kind !== "delivery" && (
            <Text
              id="d-value"
              label={kind === "percent" ? "Percentage off" : "Taka off the order"}
              value={value}
              onChange={setValue}
              number
              required
              max={kind === "percent" ? 100 : undefined}
              hint={kind === "amount" && Number(value) > 0 ? `${formatTaka(Number(value))} off each order.` : undefined}
            />
          )}
          <Text id="d-min" label="Smallest order (Tk)" value={minAmount} onChange={(v) => (setMinAmount(v), v && setMinQuantity(""))} number hint="Leave empty for no minimum." />
          <Text id="d-qty" label="Products needed" value={minQuantity} onChange={(v) => (setMinQuantity(v), v && setMinAmount(""))} whole hint="Or a minimum number of products." />
          <Text id="d-start" label="Starts" type="datetime-local" value={startsAt} onChange={setStartsAt} required />
          <Text id="d-end" label="Ends" type="datetime-local" value={endsAt} onChange={setEndsAt} hint="Leave empty for no end." />
          {!automatic && <Text id="d-limit" label="Total uses" value={usageLimit} onChange={setUsageLimit} whole hint="Leave empty for no limit." />}
        </div>
        {!automatic && <Check checked={oncePerCustomer} onChange={setOncePerCustomer} label="Each customer can use it once" />}
        {kind !== "delivery" && (
          <div className="grid gap-1.5">
            <Label>Only for these collections</Label>
            <CollectionPicker collections={collections} value={picked} onChange={setPicked} />
            {!picked.length && <p className="text-xs text-muted-foreground">None picked: it works on all products.</p>}
          </div>
        )}
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">Can be used together with</legend>
          <Check checked={combines.product} onChange={(product) => setCombines({ ...combines, product })} label="Product discounts" />
          <Check checked={combines.order} onChange={(order) => setCombines({ ...combines, order })} label="Order discounts" />
          {kind !== "delivery" && <Check checked={combines.delivery} onChange={(delivery) => setCombines({ ...combines, delivery })} label="Free delivery" />}
        </fieldset>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            {pending && <Loader2Icon className="animate-spin" />}
            {d ? "Save" : "Add"}
          </Button>
        </div>
      </form>
    </DialogContent>
  )
}

function Choice({ label, items, value, onChange }: { label: string; items: readonly { value: string; label: string }[]; value: string; onChange: (v: string) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex flex-wrap gap-2">
      {items.map((i) => (
        <Button key={i.value} type="button" role="radio" aria-checked={value === i.value} size="sm" variant={value === i.value ? "default" : "outline"} onClick={() => onChange(i.value)}>
          {i.label}
        </Button>
      ))}
    </div>
  )
}

function Check({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <Label className="flex items-center gap-2 font-normal">
      <Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} />
      {label}
    </Label>
  )
}

function Text({
  id,
  label,
  onChange,
  hint,
  number,
  whole,
  ...props
}: Omit<React.ComponentProps<typeof Input>, "onChange"> & { id: string; label: string; onChange: (v: string) => void; hint?: string; number?: boolean; whole?: boolean }) {
  return (
    <div className="grid content-start gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        autoComplete="off"
        onChange={(e) => onChange(e.target.value)}
        {...(number || whole ? { type: "number", inputMode: whole ? "numeric" : "decimal", min: whole ? 1 : 0.01, step: whole ? 1 : 0.01 } : {})}
        {...props}
      />
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  )
}
