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
