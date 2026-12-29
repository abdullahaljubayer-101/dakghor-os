import { AlertTriangleIcon } from "lucide-react"

import { moneyTone, type MonthReport } from "@/lib/finance"
import { formatTaka } from "@/lib/orders"
import { cn } from "@/lib/utils"

/** Taka with a proper minus sign in front. */
export const signed = (amount: number) => (amount < 0 ? `−${formatTaka(-amount)}` : formatTaka(amount || 0))
/** An amount in its color: green for money in, red for money out. */
export const Money = ({ amount }: { amount: number }) => <span className={moneyTone(amount)}>{signed(amount)}</span>
export const percent = (ratio: number | null) => (ratio === null ? "-" : `${(ratio * 100).toFixed(1).replace("-", "−")}%`)

/** What to know before trusting the month's profit. */
export function ReportNotes({ report }: { report: MonthReport }) {
  const notes = [
    report.missingCost > 0 &&
      `${report.missingCost} order${report.missingCost === 1 ? " has" : "s have"} no product cost, so the profit is too high. A product in them was deleted from Shopify, or has no "Cost per item" there.`,
  ].filter(Boolean)
  if (!notes.length) return null
  return (
    <div className="grid gap-1.5 border-b bg-amber-50 px-4 py-3 text-sm text-amber-900">
      {notes.map((note) => (
        <p key={String(note)} className="flex gap-2">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
          {note}
        </p>
      ))}
    </div>
  )
}

/** One month's profit and loss, from sales down to net profit. */
export function Statement({ report: r }: { report: MonthReport }) {
  const extras = [
    { label: "Product purchases", amount: -r.stock },
    { label: "Dividends", amount: -r.dividends },
    { label: "Investments", amount: r.investments },
  ].filter((e) => e.amount !== 0)
  const prNote = !r.costWhenBought && r.pr.orders > 0 && `Marketing & PR includes ${formatTaka(r.pr.cost)} of products from ${r.pr.orders} PR order${r.pr.orders === 1 ? "" : "s"} (Tk 0).`
  return (
    <div className="grid gap-4 p-4 text-sm">
      <dl className="grid gap-1.5">
        {(r.delivered > 0 || !r.old.orders) && <Line label={`Online sales (${r.delivered} delivered)`} amount={r.sales.online} />}
        {r.old.orders > 0 && (
          <Line
            label={`${r.delivered > 0 ? "Old website orders" : "Online sales"} (${r.old.orders}), after courier charges`}
            amount={r.old.amount}
          />
        )}
        {r.sales.offline !== 0 && <Line label="Offline sales" amount={r.sales.offline} />}
        {r.sales.event !== 0 && <Line label="Event sales" amount={r.sales.event} />}
        {r.courier.total !== 0 && (
          <>
            <Line label="Delivery charges" amount={-r.courier.delivery} muted />
            <Line label="COD charges" amount={-r.courier.cod} muted />
          </>
        )}
        <Line label="Net sales" amount={r.netSales} total />
        <Line label={r.costWhenBought ? "Products bought this month" : "Product cost"} amount={-r.productCost} muted />
        <Line label="Gross profit" amount={r.grossProfit} note={percent(r.grossMargin)} total />
        {r.expenses.map((e) => (
          <Line key={e.name} label={e.name} amount={-e.amount} muted />
        ))}
        {r.expenses.length > 1 && <Line label="All expenses" amount={-r.totalExpenses} total />}
        {r.otherIncome !== 0 && <Line label="Other income" amount={r.otherIncome} />}
        <Line label="Net profit" amount={r.netProfit} note={percent(r.netMargin)} total strong />
      </dl>
      {prNote && <p className="text-xs text-muted-foreground">{prNote}</p>}
      {extras.length > 0 && (
        <dl className="grid gap-1.5 rounded-lg bg-muted/40 p-3">
          <p className="text-xs text-muted-foreground">Money that moved but isn&apos;t profit or loss</p>
          {extras.map((e) => (
            <Line key={e.label} {...e} />
          ))}
        </dl>
      )}
    </div>
  )
}

export function Line({
  label,
  amount,
  note,
  muted,
  total,
  strong,
}: {
  label: string
  amount: number
  note?: string
  muted?: boolean
  total?: boolean
  strong?: boolean
}) {
  return (
    <div className={cn("flex items-baseline justify-between gap-4", total && "border-t pt-1.5 font-medium", strong && "text-base font-semibold")}>
      <dt className={cn(muted && "text-muted-foreground")}>{label}</dt>
      <dd className="shrink-0 tabular-nums">
        {note && <span className="mr-2 text-xs font-normal text-muted-foreground">{note}</span>}
        <Money amount={amount} />
      </dd>
    </div>
  )
}
