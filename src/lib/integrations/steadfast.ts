import "server-only"

import type { SteadfastCredentials } from "@/lib/dal"

const BASE_URL = "https://portal.packzy.com/api/v1"

export class SteadfastError extends Error {}
/** Wrong keys or a lockout. Stop immediately: repeated 401s lock the keys out for an hour. */
export class SteadfastAuthError extends SteadfastError {}

async function request(
  creds: SteadfastCredentials,
  path: string,
  init?: RequestInit,
  { allowUnauthorized = false } = {},
): Promise<Response> {
  let res: Response
  try {
    res = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: {
        "Api-Key": creds.apiKey,
        "Secret-Key": creds.secretKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      cache: "no-store",
    })
  } catch {
    throw new SteadfastError("Could not reach Steadfast. Check your internet connection and try again.")
  }
  if (res.status === 401 && !allowUnauthorized) throw new SteadfastAuthError("Steadfast rejected the API key or secret key.")
  if (res.status === 403) throw new SteadfastAuthError("Steadfast says your account is not allowed right now (inactive or KYC).")
  if (res.status === 429) throw new SteadfastAuthError("Steadfast is rate-limiting these keys. Wait a while and try again.")
  return res
}

/** Used by Settings to confirm the keys work. */
export async function getBalance(creds: SteadfastCredentials): Promise<number> {
  const res = await request(creds, "/get_balance")
  if (!res.ok) throw new SteadfastError(`Steadfast answered ${res.status}.`)
  const json = (await res.json()) as { current_balance?: number }
  return Number(json.current_balance ?? 0)
}

export interface SteadfastParcel {
  invoice: string
  recipient_name: string
  recipient_phone: string
  recipient_address: string
  cod_amount: number
  recipient_email?: string
  note?: string
}

export interface BulkResult {
  invoice: string
  consignmentId: number | null
  trackingCode: string | null
  error: string | null
}

function readError(e: unknown): string {
  if (!e) return "Steadfast did not book this parcel."
  if (Array.isArray(e)) return e.join(", ")
  if (typeof e === "string") {
    try {
      const parsed = JSON.parse(e)
      if (Array.isArray(parsed)) return parsed.join(", ")
    } catch {}
    return e
  }
  return JSON.stringify(e)
}

/** Books up to 500 parcels per call. The response is 200 even when some parcels fail, so every entry is checked. */
export async function bulkCreateOrders(creds: SteadfastCredentials, parcels: SteadfastParcel[]): Promise<BulkResult[]> {
  const results: BulkResult[] = []
  for (let i = 0; i < parcels.length; i += 500) {
    const chunk = parcels.slice(i, i + 500)
    const res = await request(creds, "/create_order/bulk-order", {
      method: "POST",
      body: JSON.stringify({ data: chunk }),
    })
    if (!res.ok) throw new SteadfastError(`Steadfast could not process the booking (status ${res.status}).`)
    const json = (await res.json()) as {
      data?: { invoice: string; consignment_id: number | null; tracking_code: string | null; status: string | null; error?: unknown }[]
    }
    for (const row of json.data ?? []) {
      const ok = row.status === "success" && row.consignment_id
      results.push({
        invoice: row.invoice,
        consignmentId: ok ? row.consignment_id : null,
        trackingCode: ok ? row.tracking_code : null,
        error: ok ? null : readError(row.error),
      })
    }
  }
  return results
}

export type StatusLookup =
  | { found: true; deliveryStatus: string }
  /** `rejected`: Steadfast answered 401, which for one parcel means "not yours / unknown". It counts toward their lockout. */
  | { found: false; rejected?: boolean }

/** Current delivery status by consignment ID (when we booked it) or by invoice (our order number). */
export async function getDeliveryStatus(
  creds: SteadfastCredentials,
  by: { consignmentId: number } | { invoice: string },
): Promise<StatusLookup> {
  const path =
    "consignmentId" in by
      ? `/status_by_cid/${by.consignmentId}`
      : `/status_by_invoice/${encodeURIComponent(by.invoice)}`
  // Call getBalance first to prove the keys work: after that, a 401 here is about this one parcel, not the keys.
  const res = await request(creds, path, undefined, { allowUnauthorized: true })
  if (res.status === 401) return { found: false, rejected: true }
  if (res.status === 404) return { found: false }
  if (!res.ok) throw new SteadfastError(`Steadfast answered ${res.status}.`)
  const json = (await res.json()) as { status?: number; delivery_status?: string }
  if (json.status && json.status !== 200) return { found: false }
  return json.delivery_status ? { found: true, deliveryStatus: json.delivery_status } : { found: false }
}

export interface PaidConsignment {
  consignmentId: number
  invoice: string
  trackingCode: string | null
}

/**
 * Consignments Steadfast has paid out, newest payments first. Steadfast has no list of all parcels, but every
 * payment lists the parcels it covers, which is how we recover IDs for parcels booked outside DakghorOS.
 * `maxPages` limits how far back to look (10 payments per page).
 */
/**
 * Consignments from Steadfast's payout history. Steadfast lists payouts oldest first (10 per page),
 * so every page is walked; `newest` limits the detail lookups to the latest N payouts.
 */
export async function getPaidConsignments(
  creds: SteadfastCredentials,
  { newest }: { newest?: number } = {},
): Promise<PaidConsignment[]> {
  let ids: string[] = []
  for (let page = 1; page <= 200; page++) {
    const res = await request(creds, `/payments?page=${page}`)
    if (!res.ok) throw new SteadfastError(`Steadfast answered ${res.status} for the payments list.`)
    const json = (await res.json()) as { payments?: { payment_id: string }[] }
    const payments = json.payments ?? []
    if (payments.length === 0) break
    ids.push(...payments.map((p) => p.payment_id))
  }
  if (newest) ids = ids.slice(-newest)

  const out: PaidConsignment[] = []
  let next = 0
  async function worker() {
    while (next < ids.length) {
      const id = ids[next++]
      const res = await request(creds, `/payments/${encodeURIComponent(id)}`)
      if (!res.ok) continue
      const json = (await res.json()) as {
        payment?: { consignments?: { consignment_id: number; invoice: string; tracking_code: string | null }[] }
      }
      for (const c of json.payment?.consignments ?? []) {
        if (c.consignment_id && c.invoice) {
          out.push({ consignmentId: c.consignment_id, invoice: c.invoice, trackingCode: c.tracking_code ?? null })
        }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(5, ids.length) }, worker))
  return out
}

// ---------- Payouts ----------

export interface Payout {
  paymentId: string
  /** Steadfast's status, "paid" once the money has been sent to you. */
  status: string
  collected: number
  deliveryCharges: number
  codCharge: number
  received: number
  method: string | null
  createdAt: string | null
  paidAt: string | null
}

export interface PayoutParcel {
  consignmentId: number
  invoice: string
  /** What was collected for delivered / partly delivered parcels; the booked COD for returned ones. */
  codAmount: number
  deliveryStatus: string
}

interface RawPayout {
  payment_id: string
  amount: number
  due_bills: number
  charges: number
  total: number
  method?: string | null
  status_label: string
  created_at?: string | null
  paid_at?: string | null
  consignments?: { consignment_id: number; invoice: string; cod_amount: number; status: string }[]
}

/** Steadfast sends times as "2026-12-04 10:39:13" in Bangladesh time. */
function dhakaTime(value: string | null | undefined): string | null {
  if (!value) return null
  const iso = value.includes("T") ? value : value.replace(" ", "T") + "+06:00"
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

function toPayout(p: RawPayout): Payout {
  return {
    paymentId: p.payment_id,
    status: p.status_label,
    collected: Number(p.amount) || 0,
    deliveryCharges: Number(p.due_bills) || 0,
    codCharge: Number(p.charges) || 0,
    received: Number(p.total) || 0,
    method: p.method ?? null,
    createdAt: dhakaTime(p.created_at),
    paidAt: dhakaTime(p.paid_at),
  }
}

/** Every payout, oldest first (Steadfast's order, 10 per page). */
export async function listPayouts(creds: SteadfastCredentials): Promise<Payout[]> {
  const out: Payout[] = []
  for (let page = 1; page <= 200; page++) {
    const res = await request(creds, `/payments?page=${page}`)
    if (!res.ok) throw new SteadfastError(`Steadfast answered ${res.status} for the payments list.`)
    const json = (await res.json()) as { payments?: RawPayout[] }
    const payments = json.payments ?? []
    if (payments.length === 0) break
    out.push(...payments.map(toPayout))
  }
  return out
}

/** One payout with the parcels it covers. */
export async function getPayout(
  creds: SteadfastCredentials,
  paymentId: string,
): Promise<{ payout: Payout; parcels: PayoutParcel[] }> {
  const res = await request(creds, `/payments/${encodeURIComponent(paymentId)}`)
  if (!res.ok) throw new SteadfastError(`Steadfast answered ${res.status} for payout ${paymentId}.`)
  const json = (await res.json()) as { payment?: RawPayout }
  if (!json.payment) throw new SteadfastError(`Steadfast returned no details for payout ${paymentId}.`)
  return {
    payout: toPayout(json.payment),
    parcels: (json.payment.consignments ?? [])
      .filter((c) => c.consignment_id && c.invoice)
      .map((c) => ({
        consignmentId: c.consignment_id,
        invoice: c.invoice,
        codAmount: Number(c.cod_amount) || 0,
        deliveryStatus: c.status,
      })),
  }
}
