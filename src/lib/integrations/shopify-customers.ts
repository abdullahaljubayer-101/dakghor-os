import "server-only"

import type { ShopifyCredentials } from "@/lib/dal"
import { normalizeBdPhone } from "@/lib/orders"

import { graphql, orderGid, ShopifyError, userErrors } from "./shopify"

// Shopify tells customers apart by their email address or phone number. No two customers share either one, and the
// name and address play no part: an order that matches a customer is theirs, and their name stays as it is.

type Errors = { message: string }[]

export const customerGid = (id: number) => `gid://shopify/Customer/${id}`

/** Shopify keeps a name in two parts and joins them again with a space. */
export function nameParts(name: string) {
  const words = name.trim().split(/\s+/)
  return { firstName: words.slice(0, -1).join(" "), lastName: words[words.length - 1] }
}

/** Shopify only takes a customer's phone number with the country code. */
export const fullPhone = (phone: string) => `+88${phone}`

const CUSTOMER_FIELDS = /* GraphQL */ `
  fragment CustomerFields on Customer {
    legacyResourceId firstName lastName note tags createdAt
    defaultEmailAddress { emailAddress marketingState }
    defaultPhoneNumber { phoneNumber smsMarketingConsent { state } }
    defaultAddress { id address1 address2 city zip phone }
  }
`

interface CustomerNode {
  legacyResourceId: string
  firstName: string | null
  lastName: string | null
  note: string | null
  tags: string[]
  createdAt: string
  defaultEmailAddress: { emailAddress: string; marketingState: string } | null
  defaultPhoneNumber: { phoneNumber: string; smsMarketingConsent: { state: string } | null } | null
  defaultAddress: {
    id: string
    address1: string | null
    address2: string | null
    city: string | null
    zip: string | null
    phone: string | null
  } | null
}

export interface FetchedCustomer {
  shopifyId: number
  name: string
  email: string | null
  phone: string | null
  address: string
  city: string
  addressPhone: string | null
  addressId: string | null
  note: string | null
  tags: string[]
  emailMarketing: string
  smsMarketing: string
  createdAt: string
}

const localPhone = (phone: string | null | undefined) => normalizeBdPhone(phone) ?? (phone || null)

function toCustomer(n: CustomerNode): FetchedCustomer {
  const a = n.defaultAddress
  return {
    shopifyId: Number(n.legacyResourceId),
    name: [n.firstName, n.lastName].filter(Boolean).join(" ").trim(),
    email: n.defaultEmailAddress?.emailAddress ?? null,
    phone: localPhone(n.defaultPhoneNumber?.phoneNumber),
    address: [a?.address1, a?.address2].filter(Boolean).join(", ").trim(),
    city: [a?.city, a?.zip].filter(Boolean).join(" ").trim(),
    addressPhone: localPhone(a?.phone),
    addressId: a?.id ?? null,
    note: n.note,
    tags: n.tags,
    emailMarketing: n.defaultEmailAddress?.marketingState ?? "NOT_SUBSCRIBED",
    smsMarketing: n.defaultPhoneNumber?.smsMarketingConsent?.state ?? "NOT_SUBSCRIBED",
    createdAt: n.createdAt,
  }
}

/** Reads a whole list from Shopify, one page of 250 at a time. */
async function readAll<N, T>(creds: ShopifyCredentials, token: string, query: string, map: (node: N) => T): Promise<T[]> {
  const all: T[] = []
  let after: string | null = null
  do {
    const data: { list: { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: N[] } } = await graphql(
      creds,
      token,
      query,
      { after },
    )
    all.push(...data.list.nodes.map(map))
    after = data.list.pageInfo.hasNextPage ? data.list.pageInfo.endCursor : null
  } while (after)
  return all
}

export const fetchAllCustomers = (creds: ShopifyCredentials, token: string) =>
  readAll<CustomerNode, FetchedCustomer>(
    creds,
    token,
    `query Customers($after: String) {
      list: customers(first: 250, after: $after) { pageInfo { hasNextPage endCursor } nodes { ...CustomerFields } }
    }
    ${CUSTOMER_FIELDS}`,
    toCustomer,
  )

/** Which customer every order belongs to in Shopify. */
export const fetchOrderCustomers = (creds: ShopifyCredentials, token: string) =>
  readAll<{ legacyResourceId: string; customer: { legacyResourceId: string } | null }, { order: number; customer: number | null }>(
    creds,
    token,
    `query OrderCustomers($after: String) {
      list: orders(first: 250, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { legacyResourceId customer { legacyResourceId } }
      }
    }`,
    (o) => ({ order: Number(o.legacyResourceId), customer: o.customer ? Number(o.customer.legacyResourceId) : null }),
  )

/** One customer as in Shopify right now, or null when Shopify doesn't have them (any more). */
export async function fetchCustomer(creds: ShopifyCredentials, token: string, id: number): Promise<FetchedCustomer | null> {
  const { customer } = await graphql<{ customer: CustomerNode | null }>(
    creds,
    token,
    `query Customer($id: ID!) { customer(id: $id) { ...CustomerFields } } ${CUSTOMER_FIELDS}`,
    { id: customerGid(id) },
  )
  return customer ? toCustomer(customer) : null
}

/** The customer with this email address, or else the one with this phone number. */
export async function findCustomer(
  creds: ShopifyCredentials,
  token: string,
  { email, phone }: { email: string | null; phone: string | null },
): Promise<FetchedCustomer | null> {
  for (const identifier of [email && { emailAddress: email }, phone && { phoneNumber: fullPhone(phone) }]) {
    if (!identifier) continue
    const { customer } = await graphql<{ customer: CustomerNode | null }>(
      creds,
      token,
      `query Find($identifier: CustomerIdentifierInput!) {
        customer: customerByIdentifier(identifier: $identifier) { ...CustomerFields }
      } ${CUSTOMER_FIELDS}`,
      { identifier },
    )
    if (customer) return toCustomer(customer)
  }
  return null
}

export interface CustomerDetails {
  name: string
  email: string | null
  phone: string | null
  address: string
  city: string
  note: string | null
}

export async function createCustomer(
  creds: ShopifyCredentials,
  token: string,
  c: Pick<CustomerDetails, "name" | "email" | "phone"> & { note?: string | null },
): Promise<number> {
  const data = await graphql<{ customerCreate: { customer: { legacyResourceId: string } | null; userErrors: Errors } }>(
    creds,
    token,
    `mutation AddCustomer($input: CustomerInput!) {
      customerCreate(input: $input) { customer { legacyResourceId } userErrors { message } }
    }`,
    { input: { ...nameParts(c.name), email: c.email, phone: c.phone && fullPhone(c.phone), note: c.note } },
  )
  userErrors(data.customerCreate.userErrors)
  if (!data.customerCreate.customer) throw new ShopifyError("Shopify did not save the customer.")
  return Number(data.customerCreate.customer.legacyResourceId)
}

/** Changes a customer's own details. Only what is different is sent, so the rest stays exactly as Shopify has it. */
export async function updateCustomer(creds: ShopifyCredentials, token: string, id: number, c: CustomerDetails): Promise<void> {
  const now = await fetchCustomer(creds, token, id)
  if (!now) throw new ShopifyError("Shopify doesn't have this customer any more.")
  const input = {
    ...(c.name !== now.name ? nameParts(c.name) : {}),
    ...(c.email?.toLowerCase() !== now.email?.toLowerCase() ? { email: c.email ?? "" } : {}),
    ...(c.phone !== now.phone ? { phone: c.phone ? fullPhone(c.phone) : "" } : {}),
    ...((c.note ?? "") !== (now.note ?? "") ? { note: c.note ?? "" } : {}),
  }
  if (Object.keys(input).length) {
    const data = await graphql<{ customerUpdate: { userErrors: Errors } }>(
      creds,
      token,
      `mutation ChangeCustomer($input: CustomerInput!) { customerUpdate(input: $input) { userErrors { message } } }`,
      { input: { id: customerGid(id), ...input } },
    )
    userErrors(data.customerUpdate.userErrors)
  }
  if ((c.address !== now.address || c.city !== now.city) && (c.address || c.city)) {
    await saveAddress(creds, token, id, now.addressId, c)
  }
}

/** Changes the customer's main address, or adds their first one. */
export async function saveAddress(
  creds: ShopifyCredentials,
  token: string,
  customerId: number,
  addressId: string | null,
  c: Pick<CustomerDetails, "name" | "phone" | "address" | "city">,
): Promise<void> {
  const address = { address1: c.address, address2: "", city: c.city, zip: "" }
  const data = await graphql<{ saved: { userErrors: Errors } }>(
    creds,
    token,
    addressId
      ? `mutation ChangeAddress($customerId: ID!, $addressId: ID!, $address: MailingAddressInput!) {
          saved: customerAddressUpdate(customerId: $customerId, addressId: $addressId, address: $address) { userErrors { message } }
        }`
      : `mutation AddAddress($customerId: ID!, $address: MailingAddressInput!) {
          saved: customerAddressCreate(customerId: $customerId, address: $address, setAsDefault: true) { userErrors { message } }
        }`,
    {
      customerId: customerGid(customerId),
      ...(addressId ? { addressId, address } : { address: { ...address, ...nameParts(c.name), phone: c.phone, countryCode: "BD" } }),
    },
  )
  userErrors(data.saved.userErrors)
}

/** Shopify refuses this for a customer who has orders. */
export async function deleteCustomer(creds: ShopifyCredentials, token: string, id: number): Promise<void> {
  const data = await graphql<{ customerDelete: { userErrors: Errors } }>(
    creds,
    token,
    `mutation DeleteCustomer($id: ID!) { customerDelete(input: { id: $id }) { userErrors { message } } }`,
    { id: customerGid(id) },
  )
  userErrors(data.customerDelete.userErrors)
}

/** The customer an order is for: the one with this email or phone number, or a new one. A known one is not changed. */
export async function findOrCreateCustomer(
  creds: ShopifyCredentials,
  token: string,
  c: { name: string; email: string | null; phone: string },
): Promise<{ id: number; name: string; isNew: boolean }> {
  const known = await findCustomer(creds, token, c)
  if (known) return { id: known.shopifyId, name: known.name, isNew: false }
  return { id: await createCustomer(creds, token, c), name: c.name, isNew: true }
}

/**
 * After an order's email or phone number changed: points it to the customer they belong to. A corrected phone number
 * nobody has yet stays with the customer the order already had, as in Shopify. Returns the order's customer.
 */
export async function matchOrderCustomer(
  creds: ShopifyCredentials,
  token: string,
  shopifyOrderId: number,
  before: { email: string | null; phone: string },
  after: { name: string; email: string | null; phone: string },
): Promise<number | null> {
  const id = orderGid(shopifyOrderId)
  const { order } = await graphql<{
    order: { customer: { legacyResourceId: string; defaultEmailAddress: { emailAddress: string } | null } | null } | null
  }>(creds, token, `query Linked($id: ID!) { order(id: $id) { customer { legacyResourceId defaultEmailAddress { emailAddress } } } }`, { id })
  if (!order) throw new ShopifyError("Shopify doesn't have this order any more.")
  const current = order.customer ? Number(order.customer.legacyResourceId) : null
  const newEmail = Boolean(after.email) && after.email!.toLowerCase() !== before.email?.toLowerCase()
  const newPhone = !after.email && after.phone !== before.phone
  if (current !== null && !newEmail && !newPhone) return current

  const known = await findCustomer(creds, token, after)
  const stays = current !== null && !(newEmail && order.customer?.defaultEmailAddress)
  const target = known?.shopifyId ?? (stays ? current : await createCustomer(creds, token, after))
  if (target === null || target === current) return current
  const data = await graphql<{ orderCustomerSet: { userErrors: Errors } }>(
    creds,
    token,
    `mutation Link($orderId: ID!, $customerId: ID!) {
      orderCustomerSet(orderId: $orderId, customerId: $customerId) { userErrors { message } }
    }`,
    { orderId: id, customerId: customerGid(target) },
  )
  userErrors(data.orderCustomerSet.userErrors)
  return target
}

/** Tells Shopify that a customer doesn't want marketing emails or SMS any more. */
export async function recordMarketingStop(creds: ShopifyCredentials, token: string, id: number, channel: "email" | "sms"): Promise<void> {
  const kind = channel === "email" ? "Email" : "Sms"
  const data = await graphql<{
    saved: { customer: { email?: { state: string } | null; phone?: { sms: { state: string } | null } | null } | null; userErrors: Errors }
  }>(
    creds,
    token,
    `mutation StopMarketing($input: Customer${kind}MarketingConsentUpdateInput!) {
      saved: customer${kind}MarketingConsentUpdate(input: $input) {
        customer { ${channel === "email" ? "email: defaultEmailAddress { state: marketingState }" : "phone: defaultPhoneNumber { sms: smsMarketingConsent { state } }"} }
        userErrors { message }
      }
    }`,
    {
      input: {
        customerId: customerGid(id),
        // Without the level and the time, Shopify ignores this for someone who never signed up, and gives no error.
        [`${channel}MarketingConsent`]: {
          marketingState: "UNSUBSCRIBED",
          marketingOptInLevel: "SINGLE_OPT_IN",
          consentUpdatedAt: new Date().toISOString(),
        },
      },
    },
  )
  userErrors(data.saved.userErrors)
  const state = channel === "email" ? data.saved.customer?.email?.state : data.saved.customer?.phone?.sms?.state
  if (state !== "UNSUBSCRIBED") throw new Error(`Shopify still says ${state ?? "nothing"} for this customer.`)
}
