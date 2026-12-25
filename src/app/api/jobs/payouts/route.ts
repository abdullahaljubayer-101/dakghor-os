import { runPayoutCheck } from "@/lib/jobs/payouts"

/** Every three hours. Private, like the daily job: only Vercel's scheduler can start it. */
export async function POST() {
  const payouts = await runPayoutCheck()
  console.log("[payout job]", JSON.stringify(payouts))
  return Response.json(payouts, { status: payouts.ok ? 200 : 500 })
}
