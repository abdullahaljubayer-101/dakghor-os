import "server-only"

import { createClient } from "@supabase/supabase-js"

import { jobKey } from "@/lib/crypto"
import type { BusinessContext } from "@/lib/dal"
import type { Database } from "@/lib/database.types"

/**
 * Database access for code that runs without a signed-in user (webhooks and the daily job). The key in the
 * header is what row level security checks. DakghorOS has one business, so there is nothing to choose.
 */
export async function jobContext(): Promise<BusinessContext> {
  const supabase = createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { "x-dakghor-job": jobKey() } },
    },
  )
  const { data: business, error } = await supabase.from("businesses").select("*").single()
  if (error) throw error
  return { supabase, business }
}

/** Notes what a job did, so Settings can show it. */
export async function recordRun(
  ctx: BusinessContext,
  run: { job: "backup" | "shopify" | "payouts"; ok: boolean; message: string; file?: string; file_bytes?: number },
) {
  const { error } = await ctx.supabase.from("job_runs").insert({ business_id: ctx.business.id, ...run })
  if (error) console.error("[job] could not save the run", error)
}
