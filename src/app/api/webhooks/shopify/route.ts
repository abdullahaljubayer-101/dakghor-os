import { createHmac, timingSafeEqual } from "node:crypto"

import { getShopifyCredentials } from "@/lib/dal"
import { jobContext } from "@/lib/jobs/context"
import { importShopifyOrder } from "@/lib/order-import"

const TOPICS = ["orders/create", "orders/cancelled"]

/** Shopify calls this when an order is placed or cancelled. Anything Shopify didn't sign is refused. */
export async function POST(request: Request) {
  const signature = request.headers.get("x-shopify-hmac-sha256")
  const shop = request.headers.get("x-shopify-shop-domain")
  if (!signature || !shop) return new Response("Not signed.", { status: 401 })
  const body = await request.text()

  try {
    const ctx = await jobContext()
    const creds = await getShopifyCredentials(ctx)
    if (!creds) return new Response("Shopify is not connected.", { status: 500 })

    const expected = createHmac("sha256", creds.clientSecret).update(body, "utf8").digest()
    const received = Buffer.from(signature, "base64")
    if (shop !== creds.storeDomain || received.length !== expected.length || !timingSafeEqual(received, expected)) {
      return new Response("Wrong signature.", { status: 401 })
    }

    const topic = request.headers.get("x-shopify-topic") ?? ""
    const id = Number((JSON.parse(body) as { id?: unknown }).id)
    if (TOPICS.includes(topic) && Number.isSafeInteger(id) && id > 0) await importShopifyOrder(ctx, creds, id)
    return new Response(null, { status: 200 })
  } catch (e) {
    // Shopify sends it again later when it gets an error back.
    console.error("[shopify webhook]", e)
    return new Response("Failed, please retry.", { status: 500 })
  }
}
