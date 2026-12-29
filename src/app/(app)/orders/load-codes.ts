import "server-only"

import { getShopifyCredentials, type SessionContext } from "@/lib/dal"
import type { DiscountCode } from "@/lib/discounts"
import { getAccessToken, ShopifyError } from "@/lib/integrations/shopify"
import { fetchDiscountCodes } from "@/lib/integrations/shopify-discounts"

export type LoadedCodes = { codes: DiscountCode[]; error?: string }

/** Shopify's discount codes as they are right now. A problem here never stops the rest of the form. */
export async function loadCodes(ctx: SessionContext): Promise<LoadedCodes> {
  try {
    const creds = await getShopifyCredentials(ctx)
    if (!creds) return { codes: [], error: "Connect Shopify in Settings to use discount codes." }
    return { codes: await fetchDiscountCodes(creds, await getAccessToken(creds)) }
  } catch (e) {
    if (e instanceof ShopifyError) return { codes: [], error: e.message }
    console.error("[discount codes]", e)
    return { codes: [], error: "The discount codes could not be loaded. Reload the page to try again." }
  }
}
