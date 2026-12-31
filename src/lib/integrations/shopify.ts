import "server-only"

import type { ShopifyCredentials } from "@/lib/dal"
import type { PaymentStatus } from "@/lib/database.types"
import { FREE_DELIVERY, type OrderItem } from "@/lib/orders"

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

export async function graphql<T>(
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
      throw new ShopifyError("Shopify refused access. Check that the app is installed with its order and fulfillment scopes.")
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
      const msg = [...new Set(json.errors.map((e) => e.message))].join("; ")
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

/** Tags on orders made in DakghorOS. */
export const SOURCE_TAGS = { chat: "Chat order", phone: "Phone order" } as const

/** Shopify refuses an address without a city, so this stands for "no city". */
export const NO_CITY = "-"

/** On orders from before Shopify that DakghorOS put there. DakghorOS has them already. */
export const OLD_ORDER_TAG = "Old order"

const ORDER_FIELDS = /* GraphQL */ `
  fragment OrderFields on Order {
    legacyResourceId
    name
    createdAt
    cancelledAt
    displayFinancialStatus
    displayFulfillmentStatus
    paymentGatewayNames
    note
    email
    phone
    customer { legacyResourceId }
    tags
    totalReceivedSet { shopMoney { amount } }
    netPaymentSet { shopMoney { amount } }
    currentTotalPriceSet { shopMoney { amount } }
    totalPriceSet { shopMoney { amount } }
    totalDiscountsSet { shopMoney { amount } }
    shippingAddress { name phone address1 address2 city zip }
    billingAddress { name phone }
    shippingLine { title originalPriceSet { shopMoney { amount } } discountedPriceSet { shopMoney { amount } } }
    lineItems(first: 100) {
      nodes {
        name
        quantity
        currentQuantity
        variant { legacyResourceId }
        originalUnitPriceSet { shopMoney { amount } }
      }
    }
  }
`

const ORDERS_QUERY = /* GraphQL */ `
  query Orders($after: String, $query: String) {
    orders(first: 100, after: $after, sortKey: CREATED_AT, query: $query) {
      pageInfo { hasNextPage endCursor }
      nodes { ...OrderFields }
    }
  }
  ${ORDER_FIELDS}
`

const ORDER_QUERY = /* GraphQL */ `
  query Order($id: ID!) {
    order(id: $id) { ...OrderFields }
  }
  ${ORDER_FIELDS}
`

const ORDERS_BY_ID_QUERY = /* GraphQL */ `
  query OrdersById($ids: [ID!]!) {
    nodes(ids: $ids) { ...OrderFields }
  }
  ${ORDER_FIELDS}
`

interface ShopifyOrderNode {
  legacyResourceId: string
  name: string
  createdAt: string
  cancelledAt: string | null
  displayFinancialStatus: string | null
  displayFulfillmentStatus: string
  paymentGatewayNames: string[]
  note: string | null
  email: string | null
  phone: string | null
  customer: { legacyResourceId: string } | null
  tags: string[]
  totalReceivedSet: { shopMoney: { amount: string } }
  netPaymentSet: { shopMoney: { amount: string } }
  currentTotalPriceSet: { shopMoney: { amount: string } }
  totalPriceSet: { shopMoney: { amount: string } }
  totalDiscountsSet: { shopMoney: { amount: string } } | null
  shippingAddress: {
    name: string | null
    phone: string | null
    address1: string | null
    address2: string | null
    city: string | null
    zip: string | null
  } | null
  billingAddress: { name: string | null; phone: string | null } | null
  shippingLine: {
    title: string
    originalPriceSet: { shopMoney: { amount: string } }
    discountedPriceSet: { shopMoney: { amount: string } }
  } | null
  lineItems: {
    nodes: {
      name: string
      quantity: number
      currentQuantity: number
      variant: { legacyResourceId: string } | null
      originalUnitPriceSet: { shopMoney: { amount: string } }
    }[]
  }
}

export interface FetchedOrder {
  shopifyOrderId: number
  orderNumber: string
  createdAt: string
  cancelled: boolean
  /** What Shopify's Unfulfilled / On hold / In progress / Fulfilled is called here; null for anything in between. */
  orderStatus: "pending" | "hold" | "processing" | "complete" | null
  /** The money that came in, less what was refunded. */
  netPaid: number
  paymentStatus: PaymentStatus
  /** Part of the total that came in by bKash while the rest is still unpaid. */
  bkashPaid: number
  /** Orders made in DakghorOS carry a tag that says where they came from. */
  source: "shopify" | "chat" | "phone"
  /** From before Shopify, put there by DakghorOS. */
  isOld: boolean
  /** The Shopify customer the order belongs to. The name below is the one of the delivery address. */
  customerId: number | null
  customerName: string
  phone: string
  address: string
  city: string
  shippingTitle: string | null
  /** What the customer paid for delivery; 0 when Shopify gave free delivery. */
  deliveryCharge: number
  /** The delivery price before free delivery; null when Shopify has none. */
  usualDelivery: number | null
  /** Every discount Shopify gave (codes, automatic discounts, free delivery). */
  shopifyDiscount: number
  customerNote: string | null
  email: string | null
  total: number
  items: OrderItem[]
}

/**
 * Paid in Shopify -> Paid (bKash) when bKash was the gateway, otherwise Paid (COD) (including paid orders with no
 * gateway recorded). Anything other than Paid (pending, refunded, voided...) -> Unpaid.
 */
function paymentStatusFromShopify(n: ShopifyOrderNode): PaymentStatus {
  const refundish = refundStatus(n.displayFinancialStatus)
  if (refundish) return refundish
  if (n.displayFinancialStatus !== "PAID") return "unpaid"
  return n.paymentGatewayNames.some((g) => /bkash/i.test(g)) ? "paid_bkash" : "paid_cod"
}

/** Shopify's Voided / Refunded / Partially refunded, or null for anything else. */
export function refundStatus(financial: string | null): PaymentStatus | null {
  if (financial === "VOIDED") return "voided"
  if (financial === "REFUNDED") return "refunded"
  if (financial === "PARTIALLY_REFUNDED") return "partially_refunded"
  return null
}

const deliveryCharge = (n: ShopifyOrderNode) => Number(n.shippingLine?.discountedPriceSet.shopMoney.amount ?? 0)

const STAGES: Record<string, FetchedOrder["orderStatus"]> = {
  UNFULFILLED: "pending",
  ON_HOLD: "hold",
  IN_PROGRESS: "processing",
  FULFILLED: "complete",
}

function toFetchedOrder(n: ShopifyOrderNode): FetchedOrder {
  const ship = n.shippingAddress
  const cancelled = Boolean(n.cancelledAt)
  // A cancelled order has every quantity and its current total at 0, so keep what was originally ordered.
  const quantity = (i: ShopifyOrderNode["lineItems"]["nodes"][number]) => (cancelled ? i.quantity : i.currentQuantity)
  return {
    shopifyOrderId: Number(n.legacyResourceId),
    orderNumber: n.name.replace(/^#/, ""),
    createdAt: n.createdAt,
    cancelled,
    orderStatus: STAGES[n.displayFulfillmentStatus] ?? null,
    netPaid: Number(n.netPaymentSet.shopMoney.amount),
    paymentStatus: paymentStatusFromShopify(n),
    bkashPaid:
      n.displayFinancialStatus === "PARTIALLY_PAID" && n.paymentGatewayNames.some((g) => /bkash/i.test(g))
        ? Number(n.totalReceivedSet.shopMoney.amount)
        : 0,
    source: n.tags.includes(SOURCE_TAGS.chat) ? "chat" : n.tags.includes(SOURCE_TAGS.phone) ? "phone" : "shopify",
    isOld: n.tags.includes(OLD_ORDER_TAG),
    customerId: n.customer ? Number(n.customer.legacyResourceId) : null,
    // The parcel goes to the person in the address, who can have another name than the customer.
    customerName: (ship?.name || n.billingAddress?.name || "").trim(),
    phone: (ship?.phone || n.billingAddress?.phone || n.phone || "").trim(),
    address: [ship?.address1, ship?.address2].filter(Boolean).join(", ").trim(),
    city: [ship?.city === NO_CITY ? "" : ship?.city, ship?.zip].filter(Boolean).join(" ").trim(),
    // Free delivery in Shopify (e.g. orders of Tk 1000+) becomes DakghorOS's "Free Delivery" option.
    shippingTitle: n.shippingLine ? (deliveryCharge(n) === 0 ? FREE_DELIVERY : n.shippingLine.title) : null,
    deliveryCharge: deliveryCharge(n),
    usualDelivery: Number(n.shippingLine?.originalPriceSet.shopMoney.amount ?? 0) || null,
    shopifyDiscount: Number(n.totalDiscountsSet?.shopMoney.amount ?? 0),
    customerNote: n.note?.trim() || null,
    email: n.email?.trim() || null,
    total: Number((cancelled ? n.totalPriceSet : n.currentTotalPriceSet).shopMoney.amount),
    items: n.lineItems.nodes
      .filter((i) => quantity(i) > 0)
      .map((i) => ({
        name: i.name,
        variantId: i.variant ? Number(i.variant.legacyResourceId) : null,
        quantity: quantity(i),
        unitPrice: Number(i.originalUnitPriceSet.shopMoney.amount),
        // Before discounts: those are shown for the order as a whole.
        total: Number(i.originalUnitPriceSet.shopMoney.amount) * quantity(i),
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

/** One order as it is in Shopify right now, or null when Shopify doesn't have it. */
export async function fetchOrder(creds: ShopifyCredentials, shopifyOrderId: number): Promise<FetchedOrder | null> {
  const token = await getAccessToken(creds)
  const data = await graphql<{ order: ShopifyOrderNode | null }>(creds, token, ORDER_QUERY, { id: orderGid(shopifyOrderId) })
  return data.order ? toFetchedOrder(data.order) : null
}

/** Several orders as they are in Shopify right now, by Shopify order ID. */
export async function fetchOrders(creds: ShopifyCredentials, shopifyOrderIds: number[]): Promise<Map<number, FetchedOrder>> {
  const token = await getAccessToken(creds)
  const found = new Map<number, FetchedOrder>()
  for (let i = 0; i < shopifyOrderIds.length; i += 50) {
    const data = await graphql<{ nodes: (ShopifyOrderNode | null)[] }>(creds, token, ORDERS_BY_ID_QUERY, {
      ids: shopifyOrderIds.slice(i, i + 50).map(orderGid),
    })
    for (const node of data.nodes) {
      if (!node) continue
      const order = toFetchedOrder(node)
      found.set(order.shopifyOrderId, order)
    }
  }
  return found
}

async function orderIds(creds: ShopifyCredentials, query: string | null): Promise<number[]> {
  const token = await getAccessToken(creds)
  const ids: number[] = []
  let after: string | null = null
  do {
    const data: { orders: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: { legacyResourceId: string }[] } } =
      await graphql(
        creds,
        token,
        `query OrderIds($after: String, $query: String) {
          orders(first: 250, after: $after, query: $query) { pageInfo { hasNextPage endCursor } nodes { legacyResourceId } }
        }`,
        { after, query },
      )
    ids.push(...data.orders.nodes.map((n) => Number(n.legacyResourceId)))
    after = data.orders.pageInfo.hasNextPage ? data.orders.pageInfo.endCursor : null
  } while (after)
  return ids
}

/** Orders that changed in Shopify since then, finished ones too. */
export const changedOrderIds = (creds: ShopifyCredentials, since: Date) => orderIds(creds, `updated_at:>='${since.toISOString()}'`)

/** Every order Shopify has, or null when it has as many as expected, so none can be missing. */
export async function allOrderIds(creds: ShopifyCredentials, expected: number): Promise<number[] | null> {
  const token = await getAccessToken(creds)
  const data = await graphql<{ ordersCount: { count: number } }>(creds, token, `query Count { ordersCount(limit: null) { count } }`, {})
  return data.ordersCount.count >= expected ? null : orderIds(creds, null)
}

/** The order a fulfillment order belongs to, by its "gid://shopify/FulfillmentOrder/..." ID. */
export async function orderOfFulfillment(creds: ShopifyCredentials, id: string): Promise<number | null> {
  const token = await getAccessToken(creds)
  const data = await graphql<{ fulfillmentOrder: { order: { legacyResourceId: string } } | null }>(
    creds,
    token,
    `query OrderOf($id: ID!) { fulfillmentOrder(id: $id) { order { legacyResourceId } } }`,
    { id },
  )
  return data.fulfillmentOrder ? Number(data.fulfillmentOrder.order.legacyResourceId) : null
}

/** Whether products of a refunded or cancelled order went back into stock in Shopify. */
export async function wasRestocked(creds: ShopifyCredentials, shopifyOrderId: number): Promise<boolean> {
  return restocked(await orderState(creds, await getAccessToken(creds), shopifyOrderId))
}

// ---------- Webhooks ----------

/**
 * Shopify calls DakghorOS on these, sending only the ID; the rest is read from Shopify. The time is there because
 * Shopify drops a message that looks the same as one it sent a moment ago, and with it the second of two quick changes.
 */
const WEBHOOK_TOPICS: { topic: string; fields: string[] }[] = [
  { topic: "ORDERS_CREATE", fields: ["id", "updated_at"] },
  { topic: "ORDERS_UPDATED", fields: ["id", "updated_at"] },
  { topic: "ORDERS_CANCELLED", fields: ["id", "updated_at"] },
  { topic: "ORDERS_PAID", fields: ["id", "updated_at"] },
  { topic: "ORDERS_DELETE", fields: ["id"] },
  // On hold and In progress don't count as a change of the order itself. These carry the fulfillment order.
  { topic: "FULFILLMENT_ORDERS_PLACED_ON_HOLD", fields: [] },
  { topic: "FULFILLMENT_ORDERS_HOLD_RELEASED", fields: [] },
  { topic: "FULFILLMENT_ORDERS_PROGRESS_REPORTED", fields: [] },
  { topic: "FULFILLMENT_ORDERS_MANUALLY_REPORTED_PROGRESS_STOPPED", fields: [] },
  { topic: "PRODUCTS_CREATE", fields: ["id", "updated_at"] },
  { topic: "PRODUCTS_UPDATE", fields: ["id", "updated_at"] },
  { topic: "PRODUCTS_DELETE", fields: ["id"] },
  { topic: "CUSTOMERS_CREATE", fields: ["id", "updated_at"] },
  { topic: "CUSTOMERS_UPDATE", fields: ["id", "updated_at"] },
  { topic: "CUSTOMERS_DELETE", fields: ["id"] },
  { topic: "CUSTOMERS_MERGE", fields: ["admin_graphql_api_customer_kept_id", "admin_graphql_api_customer_deleted_id"] },
  { topic: "CUSTOMERS_EMAIL_MARKETING_CONSENT_UPDATE", fields: ["customer_id", "email_marketing_consent"] },
  { topic: "INVENTORY_LEVELS_UPDATE", fields: ["inventory_item_id", "updated_at"] },
]

/**
 * What each order's products cost, from the "Cost per item" of the products in Shopify. Null when an item has no
 * cost there, or its product was deleted. Needs the read_products and read_inventory scopes.
 */
export async function fetchProductCosts(
  creds: ShopifyCredentials,
  token: string,
  shopifyOrderIds: number[],
): Promise<Map<number, number | null>> {
  const data = await graphql<{
    nodes: ({
      legacyResourceId: string
      lineItems: {
        pageInfo: { hasNextPage: boolean }
        nodes: { currentQuantity: number; variant: { inventoryItem: { unitCost: { amount: string } | null } } | null }[]
      }
    } | null)[]
  }>(
    creds,
    token,
    `query Costs($ids: [ID!]!) {
      nodes(ids: $ids) {
        ... on Order {
          legacyResourceId
          lineItems(first: 50) {
            pageInfo { hasNextPage }
            nodes { currentQuantity variant { inventoryItem { unitCost { amount } } } }
          }
        }
      }
    }`,
    { ids: shopifyOrderIds.map(orderGid) },
  )
  const costs = new Map<number, number | null>()
  for (const order of data.nodes) {
    if (!order) continue
    const items = order.lineItems.nodes.filter((i) => i.currentQuantity > 0)
    const known = !order.lineItems.pageInfo.hasNextPage && items.every((i) => i.variant?.inventoryItem.unitCost)
    costs.set(
      Number(order.legacyResourceId),
      known ? items.reduce((sum, i) => sum + i.currentQuantity * Number(i.variant!.inventoryItem.unitCost!.amount), 0) : null,
    )
  }
  return costs
}

/** Makes sure Shopify calls `uri` on every topic above. Returns the topics that had to be added or changed. */
export async function ensureWebhooks(creds: ShopifyCredentials, uri: string): Promise<string[]> {
  const token = await getAccessToken(creds)
  const data = await graphql<{ webhookSubscriptions: { nodes: { id: string; topic: string; uri: string; includeFields: string[] }[] } }>(
    creds,
    token,
    `query Webhooks { webhookSubscriptions(first: 100) { nodes { id topic uri includeFields } } }`,
    {},
  )
  const added: string[] = []
  for (const { topic, fields } of WEBHOOK_TOPICS) {
    const known = data.webhookSubscriptions.nodes.find((n) => n.topic === topic && n.uri === uri)
    if (known && [...known.includeFields].sort().join() === [...fields].sort().join()) continue
    const result = await graphql<{ saved: { userErrors: { message: string }[] } }>(
      creds,
      token,
      known
        ? `mutation ChangeWebhook($id: ID!, $webhook: WebhookSubscriptionInput!) {
            saved: webhookSubscriptionUpdate(id: $id, webhookSubscription: $webhook) { userErrors { message } }
          }`
        : `mutation AddWebhook($topic: WebhookSubscriptionTopic!, $webhook: WebhookSubscriptionInput!) {
            saved: webhookSubscriptionCreate(topic: $topic, webhookSubscription: $webhook) { userErrors { message } }
          }`,
      { ...(known ? { id: known.id } : { topic }), webhook: { uri, format: "JSON", includeFields: fields } },
    )
    const errors = result.saved.userErrors
    if (errors.length) throw new ShopifyError(`Shopify webhook: ${errors.map((e) => e.message).join("; ")}`)
    added.push(topic)
  }
  return added
}

// ---------- Writing statuses back to Shopify ----------

export const orderGid = (shopifyOrderId: number) => `gid://shopify/Order/${shopifyOrderId}`

const ORDER_STATE_QUERY = /* GraphQL */ `
  query OrderState($id: ID!) {
    order(id: $id) {
      cancelledAt
      displayFulfillmentStatus
      displayFinancialStatus
      fulfillmentOrders(first: 20) { nodes { id status fulfillmentHolds { id handle } } }
      fulfillments(first: 20) { id displayStatus status }
      refunds(first: 20) { refundLineItems(first: 50) { nodes { restockType } } }
    }
  }
`

interface OrderState {
  cancelledAt: string | null
  displayFulfillmentStatus: string
  displayFinancialStatus: string | null
  fulfillmentOrders: { nodes: { id: string; status: string; fulfillmentHolds: { id: string; handle: string | null }[] }[] }
  fulfillments: { id: string; displayStatus: string | null; status: string }[]
  refunds: { refundLineItems: { nodes: { restockType: string }[] } }[]
}

async function orderState(creds: ShopifyCredentials, token: string, shopifyOrderId: number): Promise<OrderState> {
  const data = await graphql<{ order: OrderState | null }>(creds, token, ORDER_STATE_QUERY, { id: orderGid(shopifyOrderId) })
  if (!data.order) throw new ShopifyError("Shopify can't find this order any more.")
  return data.order
}

export function userErrors(errors: { message: string }[] | undefined) {
  if (!errors?.length) return
  const text = errors.map((e) => e.message).join("; ")
  throw new ShopifyError(/[.!?]$/.test(text) ? text : `${text}.`)
}

export interface Tracking {
  number: string | null
}

/**
 * Marks the order Fulfilled (with the Steadfast tracking number) and Delivered. `notify` lets Shopify email the customer.
 * Safe to repeat: fulfilled items aren't fulfilled again, and delivered fulfillments are left alone.
 */
export async function markFulfilledAndDelivered(
  creds: ShopifyCredentials,
  token: string,
  shopifyOrderId: number,
  tracking: Tracking,
  notify: boolean,
): Promise<void> {
  const state = await orderState(creds, token, shopifyOrderId)
  if (state.cancelledAt) throw new ShopifyError("the order is cancelled in Shopify, so it can't be fulfilled.")

  await releaseHolds(creds, token, state)
  const after = state.fulfillmentOrders.nodes.some((f) => f.status === "ON_HOLD")
    ? await orderState(creds, token, shopifyOrderId)
    : state
  const open = after.fulfillmentOrders.nodes.filter((f) => f.status === "OPEN" || f.status === "IN_PROGRESS")

  const fulfillmentIds = state.fulfillments.filter((f) => f.status === "SUCCESS" && f.displayStatus !== "DELIVERED").map((f) => f.id)

  if (open.length) {
    const data = await graphql<{
      fulfillmentCreate: { fulfillment: { id: string } | null; userErrors: { message: string }[] }
    }>(
      creds,
      token,
      /* GraphQL */ `
        mutation Fulfill($fulfillment: FulfillmentInput!) {
          fulfillmentCreate(fulfillment: $fulfillment) {
            fulfillment { id }
            userErrors { message }
          }
        }
      `,
      {
        fulfillment: {
          lineItemsByFulfillmentOrder: open.map((f) => ({ fulfillmentOrderId: f.id })),
          notifyCustomer: notify,
          trackingInfo: tracking.number
            ? { company: "Steadfast", number: tracking.number, url: `https://steadfast.com.bd/t/${tracking.number}` }
            : { company: "Steadfast" },
        },
      },
    )
    userErrors(data.fulfillmentCreate.userErrors)
    if (data.fulfillmentCreate.fulfillment) fulfillmentIds.push(data.fulfillmentCreate.fulfillment.id)
  }

  for (const fulfillmentId of fulfillmentIds) {
    const data = await graphql<{ fulfillmentEventCreate: { userErrors: { message: string }[] } }>(
      creds,
      token,
      /* GraphQL */ `
        mutation Delivered($event: FulfillmentEventInput!) {
          fulfillmentEventCreate(fulfillmentEvent: $event) {
            userErrors { message }
          }
        }
      `,
      { event: { fulfillmentId, status: "DELIVERED" } },
    )
    userErrors(data.fulfillmentEventCreate.userErrors)
  }
}

export interface CancelResult {
  /** Voided when nothing was paid, Refunded when it was. */
  payment: PaymentStatus | null
  /** It was cancelled in Shopify before, so nothing was done now. */
  already: boolean
  /** The order was cancelled, but the part to send back could not be recorded. */
  refundProblem?: string
  /** Whether the products went back into stock: just now, earlier (it was already cancelled there), or not. */
  restocked: "now" | "before" | "no"
}

const restocked = (state: OrderState) =>
  state.refunds.some((r) => r.refundLineItems.nodes.some((l) => l.restockType !== "NO_RESTOCK"))

function alreadyCancelled(state: OrderState): CancelResult {
  return { payment: refundStatus(state.displayFinancialStatus), restocked: restocked(state) ? "before" : "no", already: true }
}

/**
 * Cancels the order: refunds whatever was paid to the original payment method. `notify` emails the customer. `restock`
 * puts the items back into stock; a parcel that already left only comes back into stock once it's received.
 * With `refund` off no money goes back, so the caller can send back a part.
 * Does nothing if it's already cancelled in Shopify.
 */
export async function cancelOrder(
  creds: ShopifyCredentials,
  token: string,
  shopifyOrderId: number,
  staffNote: string,
  restock: boolean,
  refund: boolean,
  notify: boolean,
): Promise<CancelResult> {
  const state = await orderState(creds, token, shopifyOrderId)
  if (state.cancelledAt) return alreadyCancelled(state)

  // Shopify won't cancel an order that is "In progress" (what Send sets), and for unpaid orders it doesn't even
  // say so: the cancel job just ends without cancelling. Move those back to open first.
  const reopened = state.fulfillmentOrders.nodes.filter((f) => f.status === "IN_PROGRESS").map((f) => f.id)
  try {
    for (const id of reopened) await openFulfillmentOrder(creds, token, id)
    return await runCancel(creds, token, shopifyOrderId, staffNote, restock, refund, notify)
  } catch (e) {
    // Not cancelled after all: put "In progress" back so Shopify still matches DakghorOS.
    const now = await orderState(creds, token, shopifyOrderId).catch(() => null)
    if (now?.cancelledAt) return { payment: refundStatus(now.displayFinancialStatus), restocked: restock ? "now" : "no", already: false }
    for (const id of reopened) await reportFulfillmentProgress(creds, token, id).catch(() => {})
    throw e
  }
}

async function runCancel(
  creds: ShopifyCredentials,
  token: string,
  shopifyOrderId: number,
  staffNote: string,
  restock: boolean,
  refund: boolean,
  notify: boolean,
): Promise<CancelResult> {
  const data = await graphql<{
    orderCancel: { job: { id: string; done: boolean } | null; orderCancelUserErrors: { message: string }[] }
  }>(
    creds,
    token,
    /* GraphQL */ `
      mutation Cancel($orderId: ID!, $staffNote: String, $restock: Boolean!, $refund: Boolean!, $notify: Boolean!) {
        orderCancel(
          orderId: $orderId
          reason: OTHER
          restock: $restock
          refundMethod: { originalPaymentMethodsRefund: $refund }
          notifyCustomer: $notify
          staffNote: $staffNote
        ) {
          job { id done }
          orderCancelUserErrors { message }
        }
      }
    `,
    { orderId: orderGid(shopifyOrderId), staffNote: staffNote.slice(0, 255), restock, refund, notify },
  )
  userErrors(data.orderCancel.orderCancelUserErrors)

  // Cancelling runs as a background job in Shopify. Wait briefly so we only report success once it's done,
  // and hand back the payment status it ends on (Voided when nothing was paid, Refunded when it was).
  for (let i = 0; i < 15; i++) {
    const after = await orderState(creds, token, shopifyOrderId)
    if (after.cancelledAt) return { payment: refundStatus(after.displayFinancialStatus), restocked: restock ? "now" : "no", already: false }
    await new Promise((r) => setTimeout(r, 1000))
  }
  throw new ShopifyError("Shopify took the cancel request but didn't cancel the order. Open it in Shopify to see why.")
}

// ---------- Hold / in progress / paid ----------

const HOLD_HANDLE = "dakghoros"

/** Hold is the same thing here and in Shopify, so it doesn't matter where the order was put on hold. */
async function releaseHolds(creds: ShopifyCredentials, token: string, state: OrderState) {
  for (const fo of state.fulfillmentOrders.nodes) {
    const holdIds = fo.fulfillmentHolds.map((h) => h.id)
    if (!holdIds.length) continue
    const data = await graphql<{ fulfillmentOrderReleaseHold: { userErrors: { message: string }[] } }>(
      creds,
      token,
      /* GraphQL */ `
        mutation Release($id: ID!, $holdIds: [ID!]) {
          fulfillmentOrderReleaseHold(id: $id, holdIds: $holdIds) {
            userErrors { message }
          }
        }
      `,
      { id: fo.id, holdIds },
    )
    userErrors(data.fulfillmentOrderReleaseHold.userErrors)
  }
}

/**
 * Mirrors DakghorOS's Pending / Hold / Processing on Shopify's fulfillment orders:
 * Hold -> "On hold", Processing (booked in Steadfast) -> "In progress", Pending -> back to "Unfulfilled".
 * A fulfilled order is left alone, unless `reopen` says it isn't finished after all.
 */
export async function setFulfillmentStage(
  creds: ShopifyCredentials,
  token: string,
  shopifyOrderId: number,
  stage: "pending" | "hold" | "processing",
  reopen = false,
): Promise<void> {
  let state = await orderState(creds, token, shopifyOrderId)
  if (state.cancelledAt) throw new ShopifyError("the order is cancelled in Shopify.")
  if (reopen) {
    for (const f of state.fulfillments.filter((f) => f.status === "SUCCESS")) {
      const data = await graphql<{ fulfillmentCancel: { userErrors: { message: string }[] } }>(
        creds,
        token,
        `mutation Unfulfill($id: ID!) { fulfillmentCancel(id: $id) { userErrors { message } } }`,
        { id: f.id },
      )
      userErrors(data.fulfillmentCancel.userErrors)
    }
    state = await orderState(creds, token, shopifyOrderId)
  }

  if (stage === "hold") {
    for (const fo of state.fulfillmentOrders.nodes.filter((f) => f.status === "OPEN" || f.status === "IN_PROGRESS")) {
      const data = await graphql<{ fulfillmentOrderHold: { userErrors: { message: string }[] } }>(
        creds,
        token,
        /* GraphQL */ `
          mutation Hold($id: ID!, $hold: FulfillmentOrderHoldInput!) {
            fulfillmentOrderHold(id: $id, fulfillmentHold: $hold) {
              userErrors { message }
            }
          }
        `,
        { id: fo.id, hold: { reason: "OTHER", reasonNotes: "On hold in DakghorOS", handle: HOLD_HANDLE, notifyMerchant: false } },
      )
      userErrors(data.fulfillmentOrderHold.userErrors)
    }
    return
  }

  await releaseHolds(creds, token, state)
  const fresh = await orderState(creds, token, shopifyOrderId)
  for (const fo of fresh.fulfillmentOrders.nodes) {
    if (stage === "processing" && fo.status === "OPEN") await reportFulfillmentProgress(creds, token, fo.id)
    else if (stage === "pending" && fo.status === "IN_PROGRESS") await openFulfillmentOrder(creds, token, fo.id)
  }
}

/** Marks a fulfillment order "In progress". */
async function reportFulfillmentProgress(creds: ShopifyCredentials, token: string, id: string) {
  const data = await graphql<{ fulfillmentOrderReportProgress: { userErrors: { message: string }[] } }>(
    creds,
    token,
    /* GraphQL */ `
      mutation Progress($id: ID!) {
        fulfillmentOrderReportProgress(id: $id, progressReport: { reasonNotes: "Booked in Steadfast" }) {
          userErrors { message }
        }
      }
    `,
    { id },
  )
  userErrors(data.fulfillmentOrderReportProgress.userErrors)
}

/** Takes a fulfillment order from "In progress" back to open ("Unfulfilled"). */
async function openFulfillmentOrder(creds: ShopifyCredentials, token: string, id: string) {
  const data = await graphql<{ fulfillmentOrderOpen: { userErrors: { message: string }[] } }>(
    creds,
    token,
    /* GraphQL */ `
      mutation Open($id: ID!) {
        fulfillmentOrderOpen(id: $id) {
          userErrors { message }
        }
      }
    `,
    { id },
  )
  userErrors(data.fulfillmentOrderOpen.userErrors)
}

/**
 * Records the outstanding balance as paid in Shopify. Does nothing if Shopify already shows it Paid, or refunded: it
 * takes no new payment then, so what the rider collects after a refund is only written down here.
 */
export async function markAsPaid(creds: ShopifyCredentials, token: string, shopifyOrderId: number): Promise<void> {
  const state = await orderState(creds, token, shopifyOrderId)
  if (state.displayFinancialStatus === "PAID") return
  if (state.cancelledAt) throw new ShopifyError("the order is cancelled in Shopify, so it can't be marked paid.")
  if (refundStatus(state.displayFinancialStatus)) return
  const data = await graphql<{ orderMarkAsPaid: { userErrors: { message: string }[] } }>(
    creds,
    token,
    /* GraphQL */ `
      mutation Paid($input: OrderMarkAsPaidInput!) {
        orderMarkAsPaid(input: $input) {
          userErrors { message }
        }
      }
    `,
    { input: { id: orderGid(shopifyOrderId) } },
  )
  userErrors(data.orderMarkAsPaid.userErrors)
}
