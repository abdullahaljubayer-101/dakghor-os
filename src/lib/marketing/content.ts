import type { CampaignRow } from "@/lib/database.types"
import { BODY_MAX, SUBJECT_MAX } from "@/lib/notifications/events"
import { button, emailFrame, escapeHtml, inline, paragraph, smsParts, tidy, type EmailShop } from "@/lib/notifications/render"
import { normalizeBdPhone } from "@/lib/orders"

/** Everything about a campaign that both the server and the browser need. */

export const AUDIENCES = {
  recent: { label: "Recent customers", who: "Received an order in the last 6 months" },
  repeat: { label: "Repeat customers", who: "Received 2 or more orders" },
  lapsed: { label: "Haven't bought for a while", who: "Received an order, but not in the last 6 months" },
  never: { label: "Never received an order", who: "Cancelled, returned or never finished ordering" },
  all: { label: "Everyone", who: "All your customers" },
  picked: { label: "Only these people", who: "You type their emails and phone numbers, for example your own to try it out" },
} as const
export type Audience = keyof typeof AUDIENCES
export const isAudience = (v: unknown): v is Audience => typeof v === "string" && Object.hasOwn(AUDIENCES, v)

export const CAMPAIGN_STATUS: Record<string, { label: string; style: string }> = {
  draft: { label: "Draft", style: "bg-zinc-100 text-zinc-600 ring-zinc-500/20" },
  scheduled: { label: "Planned", style: "bg-violet-50 text-violet-700 ring-violet-600/20" },
  sending: { label: "Sending", style: "bg-sky-50 text-sky-700 ring-sky-600/20" },
  paused: { label: "Paused", style: "bg-amber-50 text-amber-700 ring-amber-600/20" },
  done: { label: "Sent", style: "bg-emerald-50 text-emerald-700 ring-emerald-600/20" },
  cancelled: { label: "Stopped", style: "bg-rose-50 text-rose-700 ring-rose-600/20" },
}

/** Brevo's free plan. */
export const EMAILS_A_DAY = 300
/** What Green Web takes for one part of an SMS, in taka. */
export const SMS_PRICE = 0.34
/** Kept in the SMS balance, so a campaign never uses up the money for order SMS. */
export const SMS_RESERVE = 100

/** Green Web only allows marketing SMS from 9 AM to 8 PM. Bangladesh is always 6 hours ahead of UTC. */
export const smsAllowed = (now: Date) => {
  const hour = (now.getUTCHours() + 6) % 24
  return hour >= 9 && hour < 20
}

/** The short address in front of every SMS stop link, like "stop.yourshop.com". Empty until it's set up. */
export const STOP_HOST = (process.env.NEXT_PUBLIC_STOP_LINK_HOST ?? "").trim().toLowerCase()
export const SAMPLE_TOKEN = "k7m2xqa"
const stopUrl = (token: string) => `https://${STOP_HOST || "short.link"}/${token}`

export type CampaignText = Pick<CampaignRow, "email_subject" | "email_body" | "sms_body">

export const BUILT_IN: CampaignText = {
  email_subject: "Something new is waiting for you at {shop}",
  email_body: `# New things just arrived

Hi {name},

We added new pieces to the shop, and we thought of you first.

[See what's new](https://lumpybumpy.shop/collections/all)

If you have a question, just reply to this email.`,
  sms_body: `প্রিয় {name}, {shop} এ নতুন কালেকশন এসেছে! দেখুন: lumpybumpy.shop`,
}

const DETAILS = ["name", "shop"]
const PLACEHOLDER = /\{([^{}\n]*)\}/g
const IMAGE = /^!\[([^\]\n]*)\]\((https:\/\/[^\s)]+)\)$/
const BUTTON = /^\[([^\]\n]+)\]\((https:\/\/[^\s)]+)\)$/

const detailProblem = (text: string) => {
  // Brevo would read these as its own instructions.
  if (/\{\{|\}\}|\{%|%\}/.test(text)) return "Use single brackets, like {name}."
  for (const [, name] of text.matchAll(PLACEHOLDER)) {
    if (!DETAILS.includes(name)) return `{${name}} isn't a detail that can be filled in. Use {name} or {shop}.`
  }
  return null
}

export function emailProblem(text: Pick<CampaignText, "email_subject" | "email_body">): string | null {
  if (!text.email_subject.trim()) return "Write a subject for the email."
  if (!text.email_body.trim()) return "Write the email."
  if (text.email_subject.length > SUBJECT_MAX) return `Use at most ${SUBJECT_MAX} characters for the subject.`
  if (text.email_body.length > BODY_MAX.email) return `Use at most ${BODY_MAX.email} characters for the email.`
  const broken = text.email_body.split("\n").map((l) => l.trim()).find((l) => /^!?\[.*\]\(.*\)$/.test(l) && !IMAGE.test(l) && !BUTTON.test(l))
  if (broken) return `This line needs a full link that starts with https://: ${broken.slice(0, 60)}`
  return detailProblem(`${text.email_subject}\n${text.email_body}`)
}

export function smsProblem(body: string): string | null {
  if (!body.trim()) return "Write the SMS."
  if (body.length > BODY_MAX.sms) return `Use at most ${BODY_MAX.sms} characters for the SMS.`
  // The stop line is always Bangla, but the message itself has to be as well.
  if (!/[\u0980-\u09ff]/.test(body)) return "An SMS must have Bangla text in it. Green Web blocks accounts that send only English."
  return detailProblem(body)
}

type Draft = Pick<CampaignRow, "name" | "audience" | "picked" | "use_email" | "use_sms"> & CampaignText

/** What still has to be done before a campaign can be sent, or null. */
export function campaignProblem(c: Draft): string | null {
  if (!c.name.trim()) return "Give the campaign a name."
  if (!c.use_email && !c.use_sms) return "Choose email, SMS or both."
  if (c.audience === "picked" && !c.picked.length) return "Type at least one email address or phone number."
  return (c.use_email ? emailProblem(c) : null) ?? (c.use_sms ? smsProblem(c.sms_body) : null)
}

/** Reads typed addresses and numbers, one per line or with commas between them. */
export function readPicked(text: string): { picked: string[]; wrong: string[] } {
  const picked = new Set<string>()
  const wrong: string[] = []
  for (const part of text.split(/[\n,;]+/).map((p) => p.trim()).filter(Boolean)) {
    const contact = part.includes("@") ? (/^[a-z0-9._%+'-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/i.test(part) ? part.toLowerCase() : null) : normalizeBdPhone(part)
    if (contact) picked.add(contact)
    else wrong.push(part)
  }
  return { picked: [...picked], wrong }
}

const fill = (text: string, details: Record<string, string>) => text.replace(PLACEHOLDER, (whole, name: string) => details[name] ?? whole)

/** A name as it may be used in a message. Characters that mean something to Brevo or in HTML are taken out. */
export const cleanName = (name: string) => name.replace(/[<>{}%\r\n]/g, "").replace(/\s+/g, " ").trim().slice(0, 60)

/** The SMS with its stop link. Every person has a link of their own. */
export const renderCampaignSms = (body: string, person: { name: string; token: string }, shop: string) =>
  `${tidy(fill(body.replaceAll("\r\n", "\n"), { name: cleanName(person.name) || "গ্রাহক", shop }))}\nSMS বন্ধ করতে: ${stopUrl(person.token)}`

/** What an SMS to an average customer costs. */
export function smsCost(body: string, shop: string) {
  const { characters, parts } = smsParts(renderCampaignSms(body, { name: "Nusrat Jahan", token: SAMPLE_TOKEN }, shop))
  return { characters, parts, taka: parts * SMS_PRICE }
}

/** For the version Brevo gets: it fills in the name and the stop link of each person itself. */
export const BREVO_FILLS_IN = { name: '{{ contact.FIRSTNAME | default:"there" }}', stop: "{{ unsubscribe }}" }

/**
 * The email with its stop link. An empty line starts a new paragraph, "# " makes a title and **two stars** bold
 * text. On a line of its own, ![text](link) is a picture and [text](link) a button.
 */
export function renderCampaignEmail(
  text: Pick<CampaignText, "email_subject" | "email_body">,
  shop: EmailShop,
  person: { name: string; stop: string },
): { subject: string; html: string; text: string } {
  const details = { name: person.name, shop: shop.name }
  // The name may hold quotes that Brevo needs as they are, so it goes in after the text is made safe for HTML.
  const put = (html: string) => fill(html, { name: person.name, shop: escapeHtml(shop.name) })
  const html: string[] = []
  const plain: string[] = []
  let lines: string[] = []
  const flush = () => {
    if (!lines.length) return
    html.push(paragraph(lines.join("\n")))
    plain.push(lines.join("\n").replace(/\*\*(.+?)\*\*/g, "$1"))
    lines = []
  }
  for (const line of text.email_body.replaceAll("\r\n", "\n").split("\n").map((l) => l.trim())) {
    const image = IMAGE.exec(line)
    const link = BUTTON.exec(line)
    if (!line) flush()
    else if (image) {
      flush()
      html.push(`<img src="${escapeHtml(image[2])}" alt="${escapeHtml(image[1])}" width="504" style="display:block;width:100%;max-width:504px;height:auto;margin:0 0 20px;border:0;border-radius:12px">`)
    } else if (link) {
      flush()
      html.push(button(link[2], link[1]))
      plain.push(`${link[1]}: ${link[2]}`)
    } else if (line.startsWith("# ")) {
      flush()
      html.push(`<h1 style="margin:0 0 20px;font-size:24px;line-height:32px;font-weight:bold">${inline(line.slice(2))}</h1>`)
      plain.push(line.slice(2))
    } else lines.push(line)
  }
  flush()

  const why = `You get this email because you are a customer of ${shop.name}.`
  const footer = `<br><br>${escapeHtml(why)}<br><a href="${person.stop}" style="color:#75695e;text-decoration:underline">Stop marketing emails</a>`
  const subject = fill(text.email_subject, details).replace(/\s+/g, " ").trim()
  return {
    subject,
    // The title is only shown by a browser, so it doesn't need the name.
    html: emailFrame({ subject: shop.name, body: put(html.join("\n")), shop, footer }),
    text: `${fill(plain.join("\n\n"), details)}\n\n${why}\nStop marketing emails: ${person.stop}`,
  }
}
