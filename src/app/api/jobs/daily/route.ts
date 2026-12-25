import { runBackup } from "@/lib/jobs/backup"
import { runShopifyCheck } from "@/lib/jobs/shopify"

/**
 * Runs once a night. vercel.json makes this a private function: it has no public address, and only Vercel's
 * scheduler can start it.
 */
export async function POST() {
  const shopify = await runShopifyCheck()
  const backup = await runBackup()
  console.log("[daily job]", JSON.stringify({ shopify, backup }))
  return Response.json({ shopify, backup }, { status: shopify.ok && backup.ok ? 200 : 500 })
}
