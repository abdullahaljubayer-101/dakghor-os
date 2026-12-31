import "server-only"

const BASE_URL = "https://api.bdbulksms.net"

export class GreenWebError extends Error {}

const MAYBE = "It may have arrived anyway, so ask the customer before you send it again."

type Answer = Record<string, unknown>

/** Green Web answers 200 for everything, so what happened is only in the text. */
async function request(path: string, params: Record<string, string>, unclear = "Try again in a moment."): Promise<Answer[]> {
  let raw: string
  try {
    const res = await fetch(BASE_URL + path, {
      method: "POST", // the token stays out of the address, where logs would keep it
      body: new URLSearchParams(params),
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    })
    raw = await res.text()
  } catch {
    throw new GreenWebError(`Green Web didn't answer. ${unclear}`)
  }
  let json: unknown
  try {
    json = JSON.parse(raw)
  } catch {
    throw new GreenWebError(`Green Web's answer can't be read. ${unclear}`)
  }
  const answers = (Array.isArray(json) ? json : [json]).filter((a): a is Answer => typeof a === "object" && a !== null)
  const failed = answers.find((a) => String(a.status).toUpperCase() === "FAILED")
  if (failed) {
    const reason = String(failed.statusmsg ?? "").replaceAll(params.token, "").trim()
    throw new GreenWebError(/invalid token/i.test(reason) ? "Green Web rejected the token." : `Green Web: ${reason || "it could not be sent."}`)
  }
  return answers
}

/** Green Web answers each question on its own: { action: "balance", response: "1392.14" }. */
function find(answers: Answer[], action: string): string | null {
  const response = answers.find((a) => a.action === action)?.response
  return response === undefined || response === null || response === "" ? null : String(response)
}

export interface SmsBalance {
  /** In taka. Null when Green Web didn't say. */
  balance: number | null
  /** The day the balance expires, as Green Web writes it. */
  expiry: string | null
}

/** Also proves that the token works. */
export async function getSmsBalance(token: string): Promise<SmsBalance> {
  const answers = await request("/g_api.php", { token, balance: "", expiry: "", json: "" })
  const balance = Number.parseFloat((find(answers, "balance") ?? "").replace(/[^\d.-]/g, ""))
  if (!Number.isFinite(balance)) {
    // Only its shape: no token, no numbers.
    console.warn("[sms] balance not found in", JSON.stringify(answers).replaceAll(token, "<token>").replace(/\d/g, "9").slice(0, 500))
  }
  return { balance: Number.isFinite(balance) ? balance : null, expiry: find(answers, "expiry") }
}

/** Sends one SMS. `to` is an 11 digit number that starts with 01. */
export async function sendSms(token: string, to: string, message: string): Promise<void> {
  const answers = await request("/api.php?json", { token, to, message }, MAYBE)
  if (!answers.some((a) => String(a.status).toUpperCase() === "SENT")) {
    throw new GreenWebError(`Green Web didn't say if it was sent. ${MAYBE}`)
  }
}
