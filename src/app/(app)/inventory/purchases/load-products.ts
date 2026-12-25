import "server-only"

import type { SessionContext } from "@/lib/dal"
import { SUPPLIERS } from "@/lib/inventory"

export interface PickProduct {
  id: string
  title: string
  variant_title: string | null
  image_url: string | null
  stock: number
  cost: number | null
}

/** What the purchase form can pick from: every product (Supabase sends at most 1000 at a time) and supplier. */
export async function purchaseFormOptions({ supabase, business }: SessionContext) {
  const products: PickProduct[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("products")
      .select("id, title, variant_title, image_url, stock, cost")
      .eq("business_id", business.id)
      .neq("status", "deleted")
      .order("title")
      .order("id")
      .range(from, from + 999)
    if (error) throw new Error(error.message)
    products.push(...data)
    if (data.length < 1000) break
  }
  const { data: used } = await supabase.from("purchases").select("supplier").eq("business_id", business.id).limit(1000)
  return { products, suppliers: [...new Set([...SUPPLIERS, ...(used ?? []).map((p) => p.supplier)])] }
}
