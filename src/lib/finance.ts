import type { EntryMonthRow, FinanceEntryRow, OldMonthRow, OrderMonthRow } from "@/lib/database.types"

/** What an entry in the cash book can be. `flow` is what it does to the money you hold. */
export const ENTRY_KINDS = {
  expense: { label: "Expense", flow: "out" },
  stock: { label: "Product purchase", flow: "out" },
  salary: { label: "Salary", flow: "out" },
  dividend: { label: "Dividend", flow: "out" },
  bonus: { label: "Bonus", flow: "out" },
  sale_offline: { label: "Offline sale", flow: "in" },
  sale_event: { label: "Event sale", flow: "in" },
  other_income: { label: "Other income", flow: "in" },
  investment: { label: "Investment", flow: "in" },
  transfer: { label: "Transfer", flow: "move" },
  reserve: { label: "Reserve fund", flow: "move" },
  payout: { label: "Steadfast payout", flow: "in" },
  order_payment: { label: "bKash order", flow: "in" },
  order_refund: { label: "bKash refund", flow: "out" },
} as const satisfies Record<string, { label: string; flow: "in" | "out" | "move" }>

export type EntryKind = keyof typeof ENTRY_KINDS
export const isEntryKind = (v: unknown): v is EntryKind => typeof v === "string" && Object.hasOwn(ENTRY_KINDS, v)

/** The ones you add by hand. The rest are recorded by DakghorOS. */
export const MANUAL_KINDS = [
  "expense",
  "stock",
  "sale_offline",
  "sale_event",
  "salary",
  "dividend",
  "bonus",
  "transfer",
  "reserve",
  "other_income",
  "investment",
] as const satisfies EntryKind[]

/** The same categories as the finance sheets. Courier charges aren't here: they come from the payouts. */
export const EXPENSE_CATEGORIES = [
  "Boosting",
  "Packaging",
  "Office & Rent",
  "Transportation",
  "Snacks",
  "Eating Out",
  "Return & Replace",
  "Marketing & PR",
  "Call, SMS & Email",
  "Domain & Hosting",
  "Transfer Fee",
  "Event",
  "Pathao Pay",
  "Other",
]

export const needsPerson = (kind: EntryKind) => ["salary", "dividend", "bonus", "investment"].includes(kind)
export const hasProductCost = (kind: EntryKind) => kind === "sale_offline" || kind === "sale_event"

export interface Account {
  id: string
  name: string
  balance: number
}

/** What an entry did to one account, or to all the money together when no account is given. */
export function entryChange(e: Pick<FinanceEntryRow, "kind" | "amount" | "account_id" | "to_account_id">, accountId?: string) {
  const amount = Number(e.amount)
  if (e.kind === "transfer") return !accountId ? 0 : e.to_account_id === accountId ? amount : e.account_id === accountId ? -amount : 0
  if (e.kind === "reserve" || (accountId && e.account_id !== accountId)) return 0
  return ENTRY_KINDS[e.kind as EntryKind].flow === "in" ? amount : -amount
}

/** Money in is green, money out is red. */
export const moneyTone = (amount: number) => (amount > 0 ? "text-money-in" : amount < 0 ? "text-money-out" : "text-muted-foreground")

/** One line that says what an entry was for. */
export function entryTitle(e: Pick<FinanceEntryRow, "kind" | "amount" | "category" | "person">): string {
  const label = ENTRY_KINDS[e.kind as EntryKind]?.label ?? e.kind
  if (e.kind === "expense") return Number(e.amount) < 0 ? `${e.category} (money back)` : e.category!
  if (e.kind === "reserve") return Number(e.amount) < 0 ? "Taken from the reserve fund" : "Put in the reserve fund"
  return e.person ? `${label} · ${e.person}` : label
}

/** Today in Bangladesh, as YYYY-MM-DD. */
export const todayDhaka = (now = new Date()) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Dhaka", year: "numeric", month: "2-digit", day: "2-digit" }).format(now)

const plainDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeZone: "UTC" })
const plainMonth = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" })
export const formatDay = (day: string) => plainDate.format(new Date(`${day}T00:00:00Z`))
export const formatMonth = (day: string) => plainMonth.format(new Date(`${day.slice(0, 7)}-01T00:00:00Z`))

export interface MonthReport {
  month: string
  delivered: number
  returned: number
  /** What customers paid: online orders, offline and event sales. */
  sales: { online: number; offline: number; event: number; total: number }
  /** Online orders from the finance sheets. Their amount is what the courier paid out, so charges are already off. */
  old: { orders: number; amount: number }
  courier: { delivery: number; cod: number; total: number }
  /** Sales after courier charges: what the finance sheets call sales. */
  netSales: number
  productCost: number
  /** Product cost is what was bought this month (as in the sheets), not what was sold. */
  costWhenBought: boolean
  missingCost: number
  /** Orders of Tk 0: products given for videos. Their cost is in the Marketing & PR expense. */
  pr: { orders: number; cost: number }
  grossProfit: number
  expenses: { name: string; amount: number }[]
  totalExpenses: number
  otherIncome: number
  netProfit: number
  /** Not profit or loss: product purchases become a cost when the product is sold, dividends share out profit. */
  stock: number
  dividends: number
  investments: number
  averageOrder: number | null
  returnRate: number | null
  roas: number | null
  grossMargin: number | null
  netMargin: number | null
}

const ratio = (a: number, b: number) => (b > 0 ? a / b : null)
const paisa = (n: number) => Math.round(n * 100) / 100

/**
 * Profit and loss per month, newest first. An order counts in the month it was delivered, together with its
 * courier charges and the cost of its products.
 */
export function buildReports(
  orderMonths: OrderMonthRow[],
  entryMonths: EntryMonthRow[],
  oldMonths: OldMonthRow[],
  losses: { month: string; amount: number }[],
  costWhenSoldFrom: string,
): MonthReport[] {
  const months = [...new Set([...orderMonths, ...entryMonths, ...oldMonths, ...losses].map((r) => r.month))].sort().reverse()
  return months.map((month) => {
    const o = orderMonths.find((r) => r.month === month)
    const entries = entryMonths.filter((r) => r.month === month)
    const total = (...kinds: EntryKind[]) =>
      paisa(entries.filter((e) => (kinds as string[]).includes(e.kind)).reduce((t, e) => t + Number(e.amount), 0))

    const sales = { online: Number(o?.collected ?? 0), offline: total("sale_offline"), event: total("sale_event"), total: 0 }
    sales.total = paisa(sales.online + sales.offline + sales.event)
    const courier = { delivery: Number(o?.delivery_fee ?? 0), cod: Number(o?.cod_fee ?? 0), total: 0 }
    courier.total = paisa(courier.delivery + courier.cod)
    const oldRow = oldMonths.find((r) => r.month === month)
    const old = { orders: Number(oldRow?.orders ?? 0), amount: Number(oldRow?.amount ?? 0) }
    const netSales = paisa(sales.total - courier.total + old.amount)
    const costWhenBought = month < costWhenSoldFrom
    const productCost = costWhenBought
      ? total("stock")
      : paisa(Number(o?.cost ?? 0) + entries.reduce((t, e) => t + Number(e.product_cost), 0))
    const grossProfit = paisa(netSales - productCost)

    const byName = new Map<string, number>()
    const pr = { orders: Number(o?.pr_orders ?? 0), cost: Number(o?.pr_cost ?? 0) }
    const loss = Number(losses.find((r) => r.month === month)?.amount ?? 0)
    // While purchases count as the cost, these products were already paid for in that number.
    if (!costWhenBought && pr.cost) byName.set("Marketing & PR", pr.cost)
    if (!costWhenBought && loss) byName.set("Damaged & lost stock", loss)
    for (const e of entries) {
      const name = e.kind === "expense" ? e.category! : e.kind === "salary" || e.kind === "bonus" ? ENTRY_KINDS[e.kind].label : null
      if (!name) continue
      byName.set(name, paisa((byName.get(name) ?? 0) + Number(e.amount)))
    }
    const expenses = [...byName].map(([name, amount]) => ({ name, amount })).sort((a, b) => b.amount - a.amount)
    const totalExpenses = paisa(expenses.reduce((t, e) => t + e.amount, 0))
    const otherIncome = total("other_income")
    const netProfit = paisa(grossProfit - totalExpenses + otherIncome)
    const delivered = Number(o?.delivered ?? 0)
    const returned = Number(o?.returned ?? 0)
    const missingCost = Number(o?.missing_cost ?? 0)

    return {
      month,
      delivered,
      returned,
      sales,
      old,
      courier,
      netSales,
      productCost,
      costWhenBought,
      missingCost,
      pr,
      grossProfit,
      expenses,
      totalExpenses,
      otherIncome,
      netProfit,
      stock: costWhenBought ? 0 : total("stock"),
      dividends: total("dividend"),
      investments: total("investment"),
      averageOrder: delivered ? ratio(sales.online, delivered) : ratio(old.amount, old.orders),
      returnRate: ratio(returned, delivered + returned),
      roas: ratio(netSales, byName.get("Boosting") ?? 0),
      // A margin without all the costs would only mislead.
      grossMargin: missingCost ? null : ratio(grossProfit, netSales),
      netMargin: missingCost ? null : ratio(netProfit, netSales),
    }
  })
}
