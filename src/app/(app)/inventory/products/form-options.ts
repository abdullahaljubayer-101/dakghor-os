import "server-only"

import type { SessionContext } from "@/lib/dal"

/** The types and tags you already use, to pick from. */
export async function productFormOptions({ supabase, business }: SessionContext) {
  const { data, error } = await supabase
    .from("products")
    .select("product_type, tags")
    .eq("business_id", business.id)
    .neq("status", "deleted")
    .limit(5000)
  if (error) throw new Error(error.message)
  const sorted = (values: string[]) => [...new Set(values.filter(Boolean))].sort()
  return { types: sorted(data.map((p) => p.product_type)), tags: sorted(data.flatMap((p) => p.tags)) }
}
