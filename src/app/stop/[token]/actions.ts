"use server"

import { jobContext } from "@/lib/jobs/context"
import { stopByToken } from "@/lib/marketing/stops"

/** Public: whoever has the link can stop the SMS to that one number, and nothing else. */
export async function stopAction(token: string): Promise<boolean> {
  if (typeof token !== "string" || !/^[a-z2-9]{7}$/.test(token)) return false
  return stopByToken(await jobContext(), token)
}
