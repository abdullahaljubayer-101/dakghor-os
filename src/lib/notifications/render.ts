import type { OrderItem } from "@/lib/orders"

import { DETAILS, eventDetails, type Channel, type Details, type NotificationEvent } from "./events"

const PLACEHOLDER = /\{([^{}\n]*)\}/g

/** An order that doesn't exist, for previews and tests. */
export const SAMPLE_ITEMS: OrderItem[] = [
  { name: "Capybara Plush", quantity: 1, unitPrice: 650, total: 650 },
  { name: "Mini Cactus", quantity: 2, unitPrice: 240, total: 480 },
]
export const sampleDetails = (shop: string, channel: Channel): Details => {
  const tk = channel === "sms" ? "৳" : "Tk "
  return {
    name: "Nusrat Jahan",
    order: "LB1234",
    total: `${tk}1,190`,
    to_pay: `${tk}690`,
    paid: `${tk}500`,
    address: "House 12, Road 5, Dhanmondi, Dhaka",
    phone: "01700000000",
    tracking: "https://steadfast.com.bd/t/SAMPLE123",
    refund: `${tk}500`,
    shop,
  }
}

/** What's wrong with a text, in words the owner can act on, or null. */
export function textProblem(event: NotificationEvent, channel: Channel, text: { subject: string; body: string }): string | null {
  const allowed: string[] = eventDetails(event, channel)
  for (const [, name] of `${text.subject}\n${text.body}`.matchAll(PLACEHOLDER)) {
    if (allowed.includes(name)) continue
    if (name === "items") return "{items} only works in emails."
    if (name in DETAILS) return `{${name}} can't be used in this message.`
    return `{${name}} isn't a detail that can be filled in. Pick one from the list.`
  }
  if (text.subject.includes("{items}")) return "{items} can't be used in the subject."
  if (text.body.split("\n").some((l) => l.includes("{items}") && l.trim() !== "{items}")) {
    return "Put {items} on a line of its own."
  }
  // Green Web suspends accounts that send SMS without Bangla.
  if (channel === "sms" && !/[\u0980-\u09ff]/.test(text.body)) return "An SMS must have Bangla text in it. Green Web blocks accounts that send only English."
  return null
}

const fill = (text: string, details: Details) =>
  text.replace(PLACEHOLDER, (whole, name: string) => details[name as keyof Details] ?? whole)

/** Fills in the details. A line that needs a detail this order doesn't have is left out. */
function fillLines(text: string, details: Details): string {
  return text
    .replaceAll("\r\n", "\n")
    .split("\n")
    .filter((line) => [...line.matchAll(PLACEHOLDER)].every(([, name]) => details[name as keyof Details] !== ""))
    .map((line) => fill(line, details))
    .join("\n")
}

export const tidy = (text: string) => text.replace(/\n{3,}/g, "\n\n").trim()

export const renderSms = (body: string, details: Details) => tidy(fillLines(body, details))

/** How many SMS a text costs. Bangla fits 70 characters in one SMS and 67 per part in a longer one. */
export function smsParts(text: string): { characters: number; parts: number } {
  const plain = /^[\x20-\x7e\n]*$/.test(text)
  const [one, more] = plain ? [160, 153] : [70, 67]
  return { characters: text.length, parts: text.length <= one ? 1 : Math.ceil(text.length / more) }
}

export const escapeHtml = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;")

const taka = (n: number) => "Tk " + n.toLocaleString("en-US", { maximumFractionDigits: 2 })

export const inline = (text: string) =>
  escapeHtml(text)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/https?:\/\/[^\s<]+/g, (url) => `<a href="${url}" style="color:#7a4a1e">${url}</a>`)

const itemsTable = (items: OrderItem[], total: string) => `
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;border-top:1px solid #ece6df">
${items
  .map(
    (i) => `<tr>
<td style="padding:12px 12px 12px 0;border-bottom:1px solid #ece6df;font-size:15px;line-height:22px">${escapeHtml(i.name)}<br><span style="color:#75695e;font-size:13px">Quantity: ${i.quantity}</span></td>
<td align="right" style="padding:12px 0;border-bottom:1px solid #ece6df;font-size:15px;line-height:22px;white-space:nowrap;vertical-align:top">${taka(i.total)}</td>
</tr>`,
  )
  .join("\n")}
<tr>
<td style="padding:12px 12px 0 0;font-size:15px;font-weight:bold">Total with delivery</td>
<td align="right" style="padding:12px 0 0;font-size:15px;font-weight:bold;white-space:nowrap">${escapeHtml(total)}</td>
</tr>
</table>`

export const button = (url: string, label: string) => `
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px"><tr>
<td style="border-radius:8px;background:#2b2320"><a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 24px;color:#ffffff;font-size:15px;font-weight:bold;text-decoration:none">${escapeHtml(label)}</a></td>
</tr></table>`

export interface EmailShop {
  name: string
  website: string
  logoUrl: string | null
}

/**
 * The subject, HTML and plain text of an email. In the body, an empty line starts a new paragraph, "# " makes a
 * title and **two stars** make bold text; {items} becomes the product table and {tracking} on its own a button.
 */
export function renderEmail(
  text: { subject: string; body: string },
  details: Details,
  items: OrderItem[],
  shop: EmailShop,
): { subject: string; html: string; text: string } {
  const subject = fill(text.subject, details).replace(/\s+/g, " ").trim()
  const blocks = text.body
    .replaceAll("\r\n", "\n")
    .split(/\n\s*\n/)
    .map((b) => b.trim())
    .filter(Boolean)

  const html: string[] = []
  const plain: string[] = []
  for (const block of blocks) {
    // {items} may stand right above or under other lines, so it splits its paragraph.
    for (const part of block.split(/^\s*(\{items\})\s*$/m)) {
      if (part === "{items}") {
        if (!items.length) continue
        html.push(itemsTable(items, details.total))
        plain.push([...items.map((i) => `${i.name} x${i.quantity} - ${taka(i.total)}`), `Total with delivery: ${details.total}`].join("\n"))
        continue
      }
      const filled = tidy(fillLines(part, details))
      if (!filled) continue
      plain.push(filled.replace(/^# /gm, "").replace(/\*\*(.+?)\*\*/g, "$1"))
      if (part.trim() === "{tracking}") html.push(button(filled, "Track your parcel"))
      else if (filled.startsWith("# ")) {
        const [title, ...rest] = filled.split("\n")
        html.push(`<h1 style="margin:0 0 20px;font-size:24px;line-height:32px;font-weight:bold">${inline(title.slice(2))}</h1>`)
        if (rest.length) html.push(paragraph(rest.join("\n")))
      } else html.push(paragraph(filled))
    }
  }

  return {
    subject,
    text: [...plain, shopLine(shop)].join("\n\n"),
    html: emailFrame({ subject, body: html.join("\n"), shop }),
  }
}

const siteOf = (shop: EmailShop) => shop.website.replace(/^https?:\/\//, "").replace(/\/$/, "")
const shopLine = (shop: EmailShop) => `${shop.name}${siteOf(shop) ? `\nhttps://${siteOf(shop)}` : ""}`

/** The page around every email: your logo on top, the text on a white card and your shop's name below it. */
export function emailFrame({ subject, body, shop, footer = "" }: { subject: string; body: string; shop: EmailShop; footer?: string }) {
  const site = siteOf(shop)
  const siteLink = site ? `<a href="https://${escapeHtml(site)}" style="color:#75695e">${escapeHtml(site)}</a>` : ""
  const mark = shop.logoUrl
    ? `<img src="${escapeHtml(shop.logoUrl)}" width="64" height="64" alt="${escapeHtml(shop.name)}" style="display:block;margin:0 auto;border:0;border-radius:12px;font-size:20px;font-weight:bold">`
    : `<span style="font-size:20px;font-weight:bold">${escapeHtml(shop.name)}</span>`
  return `<!doctype html>
<html lang="en" dir="ltr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(subject)}</title>
</head>
<body style="margin:0;padding:0;background:#f7f3ee">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f3ee"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;font-family:Arial,Helvetica,sans-serif;color:#2b2320">
<tr><td align="center" style="padding:0 0 24px">${mark}</td></tr>
<tr><td style="background:#ffffff;border-radius:16px;padding:32px 28px 12px">${body}</td></tr>
<tr><td align="center" style="padding:24px 12px 0;color:#75695e;font-size:13px;line-height:20px">${escapeHtml(shop.name)}${siteLink ? `<br>${siteLink}` : ""}${footer}</td></tr>
</table>
</td></tr></table>
</body>
</html>`
}

export const paragraph = (text: string) =>
  `<p style="margin:0 0 20px;font-size:15px;line-height:24px">${inline(text).replaceAll("\n", "<br>")}</p>`
