import { jobContext } from "@/lib/jobs/context"
import { runMarketing } from "@/lib/marketing/send"

/** Every half hour during the day. Private, like the other jobs: only Vercel's scheduler can start it. */
export async function POST() {
  const sent = await runMarketing(await jobContext())
  if (sent.emails || sent.sms) console.log("[marketing]", JSON.stringify(sent))
  return Response.json(sent)
}
