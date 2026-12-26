import { runOrderSync } from "@/lib/jobs/payouts"

/** Every three hours. Private, like the daily job: only Vercel's scheduler can start it. */
export async function POST() {
  const sync = await runOrderSync()
  console.log("[order sync]", JSON.stringify(sync))
  return Response.json(sync, { status: sync.ok ? 200 : 500 })
}
