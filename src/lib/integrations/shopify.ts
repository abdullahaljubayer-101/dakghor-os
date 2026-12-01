import "server-only"

import type { ShopifyCredentials } from "@/lib/dal"
import type { OrderItem } from "@/lib/orders"

const API_VERSION = "2026-10"

export class ShopifyError extends Error {}

/** Accepts "lumpybumpy", "lumpybumpy.myshopify.com", a full URL, or an admin.shopify.com/store/... link. */
export function normalizeStoreDomain(input: string): string | null {
  let s = input.trim().toLowerCase()
  const admin = s.match(/admin\.shopify\.com\/store\/([a-z0-9][a-z0-9-]*)/)
  if (admin) s = admin[1]
  s = s.replace(/^https?:\/\//, "").replace(/\/.*$/, "")
  if (!s.includes(".")) s = `${s}.myshopify.com`
  return /^[a-z0-9][a-z0-9-]*\.myshopify\.com$/.test(s) ? s : null
}

/** Client credentials grant: exchanges the app's client ID + secret for a 24-hour Admin API token. */
export async function getAccessToken(creds: ShopifyCredentials): Promise<string> {
  let res: Response
  try {
    res = await fetch(`https://${creds.storeDomain}/admin/oauth/access_token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "client_credentials",
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
      }),
      cache: "no-store",
    })
  } catch {
    throw new ShopifyError(`Could not reach ${creds.storeDomain}. Check the store domain.`)
  }
  if (res.status === 404) throw new ShopifyError(`No Shopify store found at ${creds.storeDomain}.`)
  if (!res.ok) {
    throw new ShopifyError(
      "Shopify rejected the Client ID or Client Secret. Check them, and make sure the app is installed on your store.",
    )
  }
  const json = (await res.json()) as { access_token?: string }
  if (!json.access_token) throw new ShopifyError("Shopify did not return an access token.")
  return json.access_token
}

interface GraphqlResponse<T> {
  data?: T
  errors?: { message: string; extensions?: { code?: string } }[]
}

async function graphql<T>(
  creds: ShopifyCredentials,
  token: string,
  query: string,
  variables: Record<string, unknown>,
): Promise<T> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const res = await fetch(`https://${creds.storeDomain}/admin/api/${API_VERSION}/graphql.json`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
      body: JSON.stringify({ query, variables }),
      cache: "no-store",
    })
    if (res.status === 401 || res.status === 403) {
      throw new ShopifyError("Shopify refused access. Check that the app has the read_orders and read_all_orders scopes.")
    }
    if (res.status === 429 || res.status >= 500) {
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)))
      continue
    }
    const json = (await res.json()) as GraphqlResponse<T>
    if (json.errors?.some((e) => e.extensions?.code === "THROTTLED")) {
      await new Promise((r) => setTimeout(r, 1000 * (attempt + 1)))
      continue
    }
    if (json.errors?.length) {
      const msg = json.errors.map((e) => e.message).join("; ")
      if (/access denied|protected customer data/i.test(msg)) {
        throw new ShopifyError(
          `Shopify denied access: ${msg}. Allow the needed scopes and protected customer data (name, phone, address) for the app.`,
        )
      }
      throw new ShopifyError(`Shopify error: ${msg}`)
    }
    if (!json.data) throw new ShopifyError("Shopify returned an empty response.")
    return json.data
  }
  throw new ShopifyError("Shopify is busy right now. Please try again in a minute.")
}

/** Used by Settings to confirm the connection works. */
export async function getShopName(creds: ShopifyCredentials): Promise<string> {
  const token = await getAccessToken(creds)
  const data = await graphql<{ shop: { name: string } }>(creds, token, "{ shop { name } }", {})
  return data.shop.name
}

const ORDERS_QUERY = /* GraphQL */ `
  query Orders($after: String, $query: String) {
    orders(first: 100, after: $after, sortKey: CREATED_AT, query: $query) {
      pageInfo { hasNextPage endCursor }
      nodes {
        legacyResourceId
        name
        createdAt
        cancelledAt
        note
        phone
        currentTotalPriceSet { shopMoney { amount } }
        totalPriceSet { shopMoney { amount } }
        shippingAddress { name phone address1 address2 city zip }
        billingAddress { name phone }
        customer { firstName lastName }
        shippingLine { title }
        lineItems(first: 100) {
          nodes {
            name
            quantity
            currentQuantity
            originalUnitPriceSet { shopMoney { amount } }
            discountedTotalSet { shopMoney { amount } }
          }
        }
      }
    }
  }
`

interface ShopifyOrderNode {
  legacyResourceId: string
  name: string
  createdAt: string
  cancelledAt: string | null
  note: string | null
  phone: string | null
  currentTotalPriceSet: { shopMoney: { amount: string } }
  totalPriceSet: { shopMoney: { amount: string } }
  shippingAddress: {
    name: string | null
    phone: string | null
    address1: string | null
    address2: string | null
    city: string | null
    zip: string | null
  } | null
  billingAddress: { name: string | null; phone: string | null } | null
  customer: { firstName: string | null; lastName: string | null } | null
  shippingLine: { title: string } | null
  lineItems: {
    nodes: {
      name: string
      quantity: number
      currentQuantity: number
      originalUnitPriceSet: { shopMoney: { amount: string } }
      discountedTotalSet: { shopMoney: { amount: string } }
    }[]
  }
}

export interface FetchedOrder {
  shopifyOrderId: number
  orderNumber: string
  createdAt: string
  cancelled: boolean
  customerName: string
  phone: string
  address: string
  city: string
  shippingTitle: string | null
  customerNote: string | null
  total: number
  items: OrderItem[]
}

function toFetchedOrder(n: ShopifyOrderNode): FetchedOrder {
  const ship = n.shippingAddress
  const customerName = [n.customer?.firstName, n.customer?.lastName].filter(Boolean).join(" ")
  const cancelled = Boolean(n.cancelledAt)
  // A cancelled order has every quantity and its current total at 0, so keep what was originally ordered.
  const quantity = (i: ShopifyOrderNode["lineItems"]["nodes"][number]) => (cancelled ? i.quantity : i.currentQuantity)
  return {
    shopifyOrderId: Number(n.legacyResourceId),
    orderNumber: n.name.replace(/^#/, ""),
    createdAt: n.createdAt,
    cancelled,
    customerName: (ship?.name || n.billingAddress?.name || customerName || "").trim(),
    phone: (ship?.phone || n.billingAddress?.phone || n.phone || "").trim(),
    address: [ship?.address1, ship?.address2].filter(Boolean).join(", ").trim(),
    city: [ship?.city, ship?.zip].filter(Boolean).join(" ").trim(),
    shippingTitle: n.shippingLine?.title ?? null,
    customerNote: n.note,
    total: Number((cancelled ? n.totalPriceSet : n.currentTotalPriceSet).shopMoney.amount),
    items: n.lineItems.nodes
      .filter((i) => quantity(i) > 0)
      .map((i) => ({
        name: i.name,
        quantity: quantity(i),
        unitPrice: Number(i.originalUnitPriceSet.shopMoney.amount),
        total: cancelled
          ? Number(i.originalUnitPriceSet.shopMoney.amount) * i.quantity
          : Number(i.discountedTotalSet.shopMoney.amount),
      })),
  }
}

/**
 * Fetches orders created after `since` (all orders when null), oldest first, one page of 100 at a time.
 * `onPage` runs after each page so progress is saved even if a later page fails.
 */
export async function fetchOrdersSince(
  creds: ShopifyCredentials,
  since: string | null,
  onPage: (orders: FetchedOrder[]) => Promise<void>,
): Promise<number> {
  const token = await getAccessToken(creds)
  const query = since ? `created_at:>='${since}'` : null
  let after: string | null = null
  let total = 0
  do {
    const data: {
      orders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: ShopifyOrderNode[] }
    } = await graphql(creds, token, ORDERS_QUERY, { after, query })
    const orders = data.orders.nodes.map(toFetchedOrder)
    if (orders.length) await onPage(orders)
    total += orders.length
    after = data.orders.pageInfo.hasNextPage ? data.orders.pageInfo.endCursor : null
  } while (after)
  return total
}
