import "server-only"

import { createHmac, timingSafeEqual } from "node:crypto"

const BASE_URL = "https://api.resend.com"

export class ResendError extends Error {}

const SENDING_ONLY = "This key can only send. Create one with Full access, so DakghorOS can also see what was delivered."

async function request<T>(apiKey: string, method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<T> {
  let res: Response
  try {
    res = await fetch(BASE_URL + path, {
      method,
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    })
  } catch {
    throw new ResendError("Could not reach Resend. Try again in a moment.")
  }
  const json = (await res.json().catch(() => ({}))) as T & { name?: string; message?: string }
  if (res.ok) return json
  if (json.name === "restricted_api_key") throw new ResendError(SENDING_ONLY)
  if (json.name === "daily_quota_exceeded") throw new ResendError("Today's 100 free emails at Resend are used up. It starts again tomorrow.")
  if (json.name === "monthly_quota_exceeded") throw new ResendError("This month's 3,000 free emails at Resend are used up.")
  if (res.status === 401 || json.name === "validation_error" && /api key/i.test(json.message ?? "")) throw new ResendError("Resend rejected the API key.")
  throw new ResendError(json.message ? `Resend: ${json.message}` : `Resend answered ${res.status}.`)
}

/** Used by Settings: the key must work, and the sender's domain must be verified. */
export async function checkSender(apiKey: string, from: string): Promise<void> {
  const { data } = await request<{ data: { name: string; status: string }[] }>(apiKey, "GET", "/domains")
  const domain = data.find((d) => d.name.toLowerCase() === from.split("@")[1]?.toLowerCase())
  if (!domain) throw new ResendError(`${from} can't be used: its domain isn't in this Resend account.`)
  if (domain.status !== "verified") throw new ResendError(`${domain.name} isn't verified at Resend yet.`)
}

const REPORTS = [
  "email.sent",
  "email.delivered",
  "email.delivery_delayed",
  "email.bounced",
  "email.complained",
  "email.failed",
  "email.suppressed",
]

/**
 * Asks Resend to report what happens to each email. Returns the secret that signs the reports, or null when the
 * webhook is already there and its secret is saved.
 */
export async function connectReports(apiKey: string, endpoint: string, hasSecret: boolean): Promise<string | null> {
  const { data } = await request<{ data: { id: string; endpoint: string; status?: string }[] | null }>(apiKey, "GET", "/webhooks")
  const ours = (data ?? []).filter((w) => w.endpoint === endpoint)
  if (hasSecret && ours.length === 1 && ours[0].status !== "disabled") return null
  const created = await request<{ signing_secret: string }>(apiKey, "POST", "/webhooks", { endpoint, events: REPORTS })
  for (const old of ours) await request(apiKey, "DELETE", `/webhooks/${old.id}`)
  return created.signing_secret
}

/** Sends one email. `messageId` is our own ID for it: sending the same one twice delivers it once. */
export async function sendEmail(
  apiKey: string,
  email: { messageId: string; from: string; fromName: string; to: string; subject: string; html: string; text: string },
): Promise<string> {
  const { id } = await request<{ id: string }>(
    apiKey,
    "POST",
    "/emails",
    {
      from: `"${email.fromName.replace(/["\\<>\r\n]/g, "")}" <${email.from}>`,
      to: [email.to],
      subject: email.subject,
      html: email.html,
      text: email.text,
      tags: [{ name: "message", value: email.messageId }],
    },
    { "Idempotency-Key": `message/${email.messageId}` },
  )
  return id
}

/** True when Resend signed this report within the last 5 minutes. */
export function signedByResend(secret: string, headers: Headers, body: string): boolean {
  const id = headers.get("svix-id")
  const timestamp = headers.get("svix-timestamp")
  const signatures = headers.get("svix-signature")
  if (!id || !timestamp || !signatures) return false
  if (!(Math.abs(Date.now() / 1000 - Number(timestamp)) < 300)) return false
  const expected = createHmac("sha256", Buffer.from(secret.replace(/^whsec_/, ""), "base64"))
    .update(`${id}.${timestamp}.${body}`)
    .digest()
  return signatures.split(" ").some((s) => {
    const [version, value] = s.split(",")
    const received = Buffer.from(value ?? "", "base64")
    return version === "v1" && received.length === expected.length && timingSafeEqual(received, expected)
  })
}
