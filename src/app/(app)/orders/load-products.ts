import "server-only"

import type { SessionContext } from "@/lib/dal"

export interface SellProduct {
  id: string
  shopify_variant_id: number
  title: string
  variant_title: string | null
  image_url: string | null
  stock: number
  price: number
}

/** Every product that is for sale, sold out ones too: the picker shows those as out of stock. */
export async function loadSellProducts({ supabase, business }: SessionContext): Promise<SellProduct[]> {
  const products: SellProduct[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabase
      .from("products")
      .select("id, shopify_variant_id, title, variant_title, image_url, stock, price")
      .eq("business_id", business.id)
      .eq("status", "active")
      .order("title")
      .order("id")
      .range(from, from + 999)
    if (error) throw new Error(error.message)
    products.push(...data.map((p) => ({ ...p, price: Number(p.price) })))
    if (data.length < 1000) return products
  }
}
