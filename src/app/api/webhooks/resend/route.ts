import { getResendWebhookSecret } from "@/lib/dal"
import { signedByResend } from "@/lib/integrations/resend"
import { jobContext } from "@/lib/jobs/context"
import { saveReport, type ResendReport } from "@/lib/notifications/messages"
import { tellCustomers } from "@/lib/notifications/order-messages"

/** Resend calls this when an email is delivered, bounces or is marked as spam. Anything it didn't sign is refused. */
export async function POST(request: Request) {
  if (!request.headers.get("svix-signature")) return new Response("Not signed.", { status: 401 })
  const body = await request.text()
  try {
    const ctx = await jobContext()
    const secret = await getResendWebhookSecret(ctx)
    if (!secret || !signedByResend(secret, request.headers, body)) return new Response("Wrong signature.", { status: 401 })
    if (await saveReport(ctx, JSON.parse(body) as ResendReport)) tellCustomers(ctx)
    return new Response(null, { status: 200 })
  } catch (e) {
    // Resend sends it again later when it gets an error back.
    console.error("[resend webhook]", e)
    return new Response("Failed, please retry.", { status: 500 })
  }
}
