import "server-only"

const BASE_URL = "https://api.brevo.com/v3"

export class BrevoError extends Error {
  /** `later` is true when the same thing can work on its own in a while, like tomorrow's free emails. */
  constructor(
    message: string,
    readonly later = false,
  ) {
    super(message)
  }
}

async function request<T>(apiKey: string, method: string, path: string, body?: unknown): Promise<T> {
  let res: Response
  try {
    res = await fetch(BASE_URL + path, {
      method,
      headers: { "api-key": apiKey, accept: "application/json", ...(body === undefined ? {} : { "Content-Type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    })
  } catch {
    throw new BrevoError("Could not reach Brevo. DakghorOS tries again later.", true)
  }
  const json = (await res.json().catch(() => ({}))) as T & { code?: string; message?: string }
  if (res.ok) return json
  const message = json.message ?? ""
  if (/ip address/i.test(message)) {
    throw new BrevoError("Brevo blocks DakghorOS because it doesn't know its address. In Brevo, open Security, then Authorized IPs, and turn off blocking for API keys.")
  }
  if (res.status === 401) throw new BrevoError("Brevo rejected the API key.")
  if (res.status === 402 || json.code === "not_enough_credits") throw new BrevoError("Today's free emails at Brevo are used up. The rest goes out tomorrow.", true)
  if (res.status === 429 || res.status >= 500) throw new BrevoError("Brevo is busy. DakghorOS tries again later.", true)
  throw new BrevoError(message ? `Brevo: ${message}` : `Brevo answered ${res.status}.`)
}

/** Used by Settings: the key must work, and the address must be a sender that Brevo has approved. */
export async function checkBrevo(apiKey: string, from: string): Promise<{ left: number | null }> {
  const left = await emailsLeft(apiKey)
  const { senders } = await request<{ senders?: { email: string; active: boolean }[] }>(apiKey, "GET", "/senders")
  const sender = senders?.find((s) => s.email.toLowerCase() === from.toLowerCase())
  if (!sender) throw new BrevoError(`${from} isn't a sender in this Brevo account.`)
  if (!sender.active) throw new BrevoError(`${from} isn't verified at Brevo yet.`)
  return { left }
}

/** How many emails can still go out today. Null when the plan has no such limit. */
export async function emailsLeft(apiKey: string): Promise<number | null> {
  const { plan } = await request<{ plan?: { type: string; credits: number; creditsType: string }[] }>(apiKey, "GET", "/account")
  const emails = plan?.find((p) => p.type !== "sms" && p.creditsType === "sendLimit")
  return emails ? Math.max(0, Math.floor(emails.credits)) : null
}

const REPORTS = ["delivered", "opened", "click", "hardBounce", "softBounce", "spam", "unsubscribed"]

/** Asks Brevo to report what happens to each email, with our token on every report. */
export async function connectBrevoReports(apiKey: string, url: string, token: string): Promise<void> {
  const { webhooks } = await request<{ webhooks?: { id: number; url: string }[] }>(apiKey, "GET", "/webhooks?type=marketing").catch((e) => {
    // Brevo answers "not found" when there are none yet.
    if (e instanceof BrevoError && /not found|404/i.test(e.message)) return { webhooks: [] }
    throw e
  })
  await request(apiKey, "POST", "/webhooks", {
    url,
    type: "marketing",
    description: "DakghorOS",
    events: REPORTS,
    auth: { type: "bearer", token },
  })
  for (const old of webhooks ?? []) if (old.url === url) await request(apiKey, "DELETE", `/webhooks/${old.id}`)
}

const FOLDER = "DakghorOS"

async function ownFolder(apiKey: string): Promise<number> {
  const { folders } = await request<{ folders?: { id: number; name: string }[] }>(apiKey, "GET", "/contacts/folders?limit=50&offset=0")
  const found = folders?.find((f) => f.name === FOLDER)
  return found?.id ?? (await request<{ id: number }>(apiKey, "POST", "/contacts/folders", { name: FOLDER })).id
}

const wait = (seconds: number) => new Promise((r) => setTimeout(r, seconds * 1000))

/** Puts these people in a new list and waits until Brevo has read them all. */
export async function createAudience(apiKey: string, name: string, people: { email: string; name: string }[]): Promise<number> {
  const { id } = await request<{ id: number }>(apiKey, "POST", "/contacts/lists", { name, folderId: await ownFolder(apiKey) })
  const { processId } = await request<{ processId: number }>(apiKey, "POST", "/contacts/import", {
    listIds: [id],
    jsonBody: people.map((p) => ({ email: p.email, attributes: { FIRSTNAME: p.name } })),
    updateExistingContacts: true,
    emptyContactsAttributes: true,
    disableNotification: true,
  })
  // Brevo allows 100 of these questions an hour, so the pauses get longer.
  for (const pause of [3, 4, 6, 8, 12, 15, 20, 25]) {
    await wait(pause)
    const { status } = await request<{ status: string }>(apiKey, "GET", `/processes/${processId}`)
    if (status === "completed") return id
    if (status === "failed" || status === "cancelled") throw new BrevoError("Brevo could not read the list of people.")
  }
  throw new BrevoError("Brevo is still reading the list of people. DakghorOS tries again later.", true)
}

/**
 * The page behind the stop link in an email. It says what people would miss, and nothing stops until they press the
 * button on it. The text is changed at Brevo: Settings, Campaigns, Unsubscribe pages.
 */
const STOP_PAGE = "6b36a1197e9a966767cd27f5"

/** Makes the campaign at Brevo. Nothing is sent yet. */
export async function createCampaign(
  apiKey: string,
  c: { name: string; from: string; fromName: string; subject: string; html: string; listId: number },
): Promise<number> {
  const { id } = await request<{ id: number }>(apiKey, "POST", "/emailCampaigns", {
    name: c.name,
    sender: { email: c.from, name: c.fromName },
    replyTo: c.from,
    subject: c.subject,
    htmlContent: c.html,
    recipients: { listIds: [c.listId] },
    unsubscriptionPageId: STOP_PAGE,
  })
  return id
}

export const sendCampaign = (apiKey: string, id: number) => request<unknown>(apiKey, "POST", `/emailCampaigns/${id}/sendNow`)

/** False when nothing of this campaign went out: it's still a draft at Brevo, or it's gone. */
export async function campaignWasSent(apiKey: string, id: number): Promise<boolean> {
  try {
    const { status } = await request<{ status: string }>(apiKey, "GET", `/emailCampaigns/${id}`)
    return status !== "draft"
  } catch (e) {
    if (e instanceof BrevoError && !e.later && /not found|does not exist/i.test(e.message)) return false
    throw e
  }
}

export const deleteCampaign = (apiKey: string, id: number) => request<unknown>(apiKey, "DELETE", `/emailCampaigns/${id}`)
