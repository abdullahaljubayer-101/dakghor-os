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
