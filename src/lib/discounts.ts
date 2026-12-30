/** A discount code from Shopify. Only active ones can be used. */
export interface DiscountCode {
  code: string
  status: "active" | "scheduled" | "expired" | "used_up"
  /** What it does, in Shopify's words. */
  summary: string | null
  startsAt: string | null
  endsAt: string | null
}

const dayFmt = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Dhaka" })
const day = (at: string) => dayFmt.format(new Date(at))

/** One short line on whether a code can be used and until when. */
export function codeStatus({ status, startsAt, endsAt }: DiscountCode): string {
  if (status === "active") return endsAt ? `Active until ${day(endsAt)}` : "Active"
  if (status === "scheduled") return startsAt ? `Starts ${day(startsAt)}` : "Not started"
  if (status === "used_up") return "Used up"
  return endsAt ? `Ended ${day(endsAt)}` : "Ended"
}

/** A discount as Shopify has it, for the Discounts page. */
export interface Discount {
  id: string
  title: string
  /** Automatic ones apply by themselves in the cart, without a code. */
  automatic: boolean
  type: "amount" | "delivery" | "bxgy" | "app"
  /** Set when another app made it; only that app can change its rules. */
  app: string | null
  codes: string[]
  status: DiscountCode["status"]
  summary: string | null
  startsAt: string
  endsAt: string | null
  used: number
  usageLimit: number | null
  oncePerCustomer: boolean
  percent: number | null
  amount: number | null
  minAmount: number | null
  minQuantity: number | null
  combines: { order: boolean; product: boolean; delivery: boolean }
  collections: { id: number; title: string }[]
  /** It has a rule this form doesn't have (certain customers, products or countries), so it's changed in Shopify. */
  special: boolean
}

/** Bangladesh has no daylight saving time, so the shop's clock is always 6 hours ahead. */
export const toDhakaInput = (at: string) => new Date(Date.parse(at) + 6 * 3600_000).toISOString().slice(0, 16)
export const fromDhakaInput = (value: string) => new Date(`${value}:00+06:00`).toISOString()
