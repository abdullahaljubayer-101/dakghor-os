import "server-only"

import { getShopifyCredentials, type SessionContext } from "@/lib/dal"
import { getAccessToken } from "@/lib/integrations/shopify"
import { fetchCollectionNames } from "@/lib/integrations/shopify-collections"

/** The types, tags and collections to pick from. `shopifyId`: the product that is being changed. */
export async function productFormOptions(ctx: SessionContext, shopifyId: number | null = null) {
  const [{ data, error }, collections] = await Promise.all([known(ctx), loadCollections(ctx, shopifyId)])
  if (error) throw new Error(error.message)
  const sorted = (values: string[]) => [...new Set(values.filter(Boolean))].sort()
  return { types: sorted(data.map((p) => p.product_type)), tags: sorted(data.flatMap((p) => p.tags)), collections }
}

const known = ({ supabase, business }: SessionContext) =>
  supabase.from("products").select("product_type, tags").eq("business_id", business.id).neq("status", "deleted").limit(5000)

/** Collections that Shopify fills by rules can't be picked by hand, so they are left out. */
async function loadCollections(ctx: SessionContext, shopifyId: number | null) {
  const creds = await getShopifyCredentials(ctx)
  if (!creds) return { all: [], mine: [] }
  const { all, mine } = await fetchCollectionNames(creds, await getAccessToken(creds), shopifyId)
  const pickable = all.filter((c) => !c.smart).map(({ id, title }) => ({ id, title }))
  return { all: pickable, mine: mine.filter((id) => pickable.some((c) => c.id === id)) }
}
