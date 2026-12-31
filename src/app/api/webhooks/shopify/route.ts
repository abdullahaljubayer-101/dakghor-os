import { createHmac, timingSafeEqual } from "node:crypto"

import { mergeCustomers, syncCustomer } from "@/lib/customers"
import { getShopifyCredentials } from "@/lib/dal"
import { orderOfFulfillment } from "@/lib/integrations/shopify"
import { jobContext } from "@/lib/jobs/context"
import { tellCustomers } from "@/lib/notifications/order-messages"
import { importShopifyOrder } from "@/lib/order-import"
import { refreshOrders } from "@/lib/order-refresh"
import { settleLevels, syncProduct } from "@/lib/stock"

/** Shopify calls this when an order, a customer, a product or stock changes. Anything Shopify didn't sign is refused. */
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
    if (topic.startsWith("orders/") || topic.startsWith("fulfillment_orders/")) tellCustomers(ctx)
    const message = JSON.parse(body) as Record<string, unknown>
    if (topic === "customers/merge") {
      const ids = ["kept", "deleted"].map((k) => Number(String(message[`admin_graphql_api_customer_${k}_id`]).split("/").pop()))
      if (ids.every((n) => Number.isSafeInteger(n) && n > 0)) await mergeCustomers(ctx, creds, ids[0], ids[1])
      return new Response(null, { status: 200 })
    }
    if (topic.startsWith("fulfillment_orders/")) {
      const { id } = (message.fulfillment_order ?? {}) as { id?: unknown }
      const orderId = typeof id === "string" && /^gid:\/\/shopify\/FulfillmentOrder\/\d+$/.test(id) ? await orderOfFulfillment(creds, id) : null
      if (orderId) await refreshOrders(ctx, creds, { shopifyIds: [orderId] })
      return new Response(null, { status: 200 })
    }
    const id = Number(message.inventory_item_id ?? message.customer_id ?? message.id)
    if (Number.isSafeInteger(id) && id > 0) {
      if (topic === "orders/create" || topic === "orders/cancelled") await importShopifyOrder(ctx, creds, id)
      if (["orders/updated", "orders/cancelled", "orders/delete"].includes(topic)) await refreshOrders(ctx, creds, { shopifyIds: [id] })
      else if (topic === "orders/paid") await refreshOrders(ctx, creds, { shopifyIds: [id], paidOnly: true })
      else if (topic.startsWith("customers")) await syncCustomer(ctx, creds, id)
      else if (topic.startsWith("products/")) await syncProduct(ctx, creds, id)
      else if (topic === "inventory_levels/update") await settleLevels(ctx, creds, [id])
    }
    return new Response(null, { status: 200 })
  } catch (e) {
    // Shopify sends it again later when it gets an error back.
    console.error("[shopify webhook]", e)
    return new Response("Failed, please retry.", { status: 500 })
  }
}
