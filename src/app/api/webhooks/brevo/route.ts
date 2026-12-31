import { createHash, timingSafeEqual } from "node:crypto"

import { getBrevoWebhookToken } from "@/lib/dal"
import { jobContext } from "@/lib/jobs/context"
import { saveBrevoReport, type BrevoReport } from "@/lib/marketing/stops"

const hash = (s: string) => createHash("sha256").update(s).digest()

/** Brevo calls this when a marketing email arrives, is opened, bounces or gets a stop. It sends our own token along. */
export async function POST(request: Request) {
  const given = /^Bearer (.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1]
  if (!given) return new Response("Not signed.", { status: 401 })
  try {
    const ctx = await jobContext()
    const token = await getBrevoWebhookToken(ctx)
    if (!token || !timingSafeEqual(hash(given), hash(token))) return new Response("Wrong token.", { status: 401 })
    const body = (await request.json()) as BrevoReport | BrevoReport[]
    for (const report of Array.isArray(body) ? body : [body]) await saveBrevoReport(ctx, report)
    return new Response(null, { status: 200 })
  } catch (e) {
    // Brevo sends it again later when it gets an error back.
    console.error("[brevo webhook]", e)
    return new Response("Failed, please retry.", { status: 500 })
  }
}
