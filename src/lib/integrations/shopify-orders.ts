import "server-only"

import type { ShopifyCredentials } from "@/lib/dal"

import { customerGid, nameParts } from "./shopify-customers"
import type { CodeResult } from "./shopify-discounts"
import { graphql, NO_CITY, orderGid, setFulfillmentStage, ShopifyError, SOURCE_TAGS, userErrors } from "./shopify"

// Making orders in Shopify, and changing ones that already came in.

const DAKGHOR_DISCOUNT = "DakghorOS discount"
const money = (amount: number) => ({ amount: amount.toFixed(2), currencyCode: "BDT" })
const round2 = (n: number) => Math.round(n * 100) / 100
type Money = { shopMoney: { amount: string } }
type Errors = { message: string }[]

// ---------- Reading an order for the editor ----------

export interface EditableOrder {
  lines: { id: number; variantId: number | null; name: string; quantity: number; unitPrice: number }[]
  /** Percentage codes, e.g. XMAS25: Shopify takes them off every product, added ones too. */
  codePercent: number
  /** Codes for a fixed amount. */
  codeAmount: number
  codeName: string | null
}

export async function fetchEditableOrder(
  creds: ShopifyCredentials,
  token: string,
  shopifyOrderId: number,
): Promise<EditableOrder> {
  const data = await graphql<{
    order: {
      lineItems: {
        nodes: {
          id: string
          name: string
          currentQuantity: number
          variant: { legacyResourceId: string } | null
          originalUnitPriceSet: Money
          discountAllocations: { allocatedAmountSet: Money; discountApplication: { index: number } }[]
        }[]
      }
      discountApplications: {
        nodes: {
          index: number
          targetType: string
          code?: string
          title?: string
          description?: string | null
          value: { percentage?: number; amount?: string }
        }[]
      }
    } | null
  }>(
    creds,
    token,
    `query Editable($id: ID!) {
      order(id: $id) {
        lineItems(first: 100) {
          nodes {
            id name currentQuantity
            variant { legacyResourceId }
            originalUnitPriceSet { shopMoney { amount } }
            discountAllocations { allocatedAmountSet { shopMoney { amount } } discountApplication { index } }
          }
        }
        discountApplications(first: 20) {
          nodes {
            index targetType
            value { ... on PricingPercentageValue { percentage } ... on MoneyV2 { amount } }
            ... on DiscountCodeApplication { code }
            ... on AutomaticDiscountApplication { title }
            ... on ManualDiscountApplication { title description }
          }
        }
      }
    }`,
    { id: orderGid(shopifyOrderId) },
  )
  if (!data.order) throw new ShopifyError("Shopify can't find this order any more.")
  const lines = data.order.lineItems.nodes.filter((l) => l.currentQuantity > 0)
  const codes = data.order.discountApplications.nodes.filter(
    (d) => d.targetType === "LINE_ITEM" && d.description !== DAKGHOR_DISCOUNT && d.title !== DAKGHOR_DISCOUNT,
  )
  const allocated = (index: number) =>
    lines.reduce(
      (t, l) =>
        t +
        l.discountAllocations
          .filter((a) => a.discountApplication.index === index)
          .reduce((s, a) => s + Number(a.allocatedAmountSet.shopMoney.amount), 0),
      0,
    )
  return {
    lines: lines.map((l) => ({
      id: legacyId(l.id),
      variantId: l.variant ? Number(l.variant.legacyResourceId) : null,
      name: l.name,
      quantity: l.currentQuantity,
      unitPrice: Number(l.originalUnitPriceSet.shopMoney.amount),
    })),
    codePercent: codes.reduce((t, d) => t + (d.value.percentage ?? 0), 0),
    codeAmount: round2(codes.filter((d) => d.value.percentage === undefined).reduce((t, d) => t + allocated(d.index), 0)),
    codeName: codes.map((d) => d.code ?? d.title).filter(Boolean).join(", ") || null,
  }
}

const legacyId = (gid: string) => Number(gid.split("/").pop())

// ---------- Editing products, delivery and discount ----------

interface CalculatedLine {
  id: string
  quantity: number
  originalUnitPriceSet: Money
  calculatedDiscountAllocations: {
    allocatedAmountSet: Money
    discountApplication: { id: string; description: string | null; value: { percentage?: number } }
  }[]
}

interface CalculatedOrder {
  id: string
  totalPriceSet: Money
  shippingLines: { id: string | null; title: string; stagedStatus: string; price: Money }[]
  lineItems: { nodes: CalculatedLine[] }
  addedLineItems: { nodes: CalculatedLine[] }
}

const CALCULATED_LINE = `
  id quantity
  originalUnitPriceSet { shopMoney { amount } }
  calculatedDiscountAllocations {
    allocatedAmountSet { shopMoney { amount } }
    discountApplication { id description value { ... on PricingPercentageValue { percentage } } }
  }`
const CALCULATED_ORDER = `
  id
  totalPriceSet { shopMoney { amount } }
  shippingLines { id title stagedStatus price { shopMoney { amount } } }
  lineItems(first: 100) { nodes { ${CALCULATED_LINE} } }
  addedLineItems(first: 100) { nodes { ${CALCULATED_LINE} } }`

export interface OrderChange {
  /** New quantities of the lines already in the order; 0 takes one out. Lines left out stay as they are. */
  quantities: { lineId: number; quantity: number }[]
  added: { variantId: number; quantity: number }[]
  deliveryTitle: string
  deliveryCharge: number
  discount: number
  /** The total shown before saving. */
  expectedTotal: number
}

/** Shopify came to another total than the one shown, so nothing was saved. */
export class TotalMismatch extends Error {
  constructor(readonly total: number) {
    super(`Shopify makes the total Tk ${total}.`)
  }
}

/**
 * Changes an order's products, delivery and DakghorOS discount in one go, and returns the new total. Nothing is
 * saved in Shopify if anything fails or its total isn't the expected one. `notify` emails the customer.
 */
export async function editOrder(
  creds: ShopifyCredentials,
  token: string,
  shopifyOrderId: number,
  change: OrderChange,
  notify: boolean,
): Promise<number> {
  const id = orderGid(shopifyOrderId)
  const begin = await graphql<{ orderEditBegin: { calculatedOrder: CalculatedOrder | null; userErrors: Errors } }>(
    creds,
    token,
    `mutation Begin($id: ID!) { orderEditBegin(id: $id) { calculatedOrder { ${CALCULATED_ORDER} } userErrors { message } } }`,
    { id },
  )
  userErrors(begin.orderEditBegin.userErrors)
  const start = begin.orderEditBegin.calculatedOrder
  if (!start) throw new ShopifyError("Shopify did not start the order edit.")

  /** Runs one step of the edit. Every step takes the edit's ID as $id. */
  async function step(field: string, params: string, args: string, variables: Record<string, unknown>) {
    const data = await graphql<Record<string, { userErrors: Errors }>>(
      creds,
      token,
      `mutation Step($id: ID!, ${params}) { ${field}(id: $id, ${args}) { userErrors { message } } }`,
      { id: start!.id, ...variables },
    )
    userErrors(data[field].userErrors)
  }
  async function preview(): Promise<CalculatedOrder> {
    const data = await graphql<{ node: CalculatedOrder | null }>(
      creds,
      token,
      `query Calc($id: ID!) { node(id: $id) { ... on CalculatedOrder { ${CALCULATED_ORDER} } } }`,
      { id: start!.id },
    )
    if (!data.node) throw new ShopifyError("Shopify lost the order edit. Please try again.")
    return data.node
  }

  // The old DakghorOS discount goes first: Shopify won't raise the quantity of a line that has one.
  const previous = new Set(
    start.lineItems.nodes.flatMap((l) =>
      l.calculatedDiscountAllocations
        .filter((a) => a.discountApplication.description === DAKGHOR_DISCOUNT)
        .map((a) => a.discountApplication.id),
    ),
  )
  for (const discountId of previous) {
    await step("orderEditRemoveDiscount", "$discountId: ID!", "discountApplicationId: $discountId", { discountId })
  }

  const wanted = new Map(change.quantities.map((q) => [q.lineId, q.quantity]))
  for (const line of start.lineItems.nodes) {
    const quantity = wanted.get(legacyId(line.id))
    if (quantity === undefined || quantity === line.quantity) continue
    await step("orderEditSetQuantity", "$lineId: ID!, $quantity: Int!", "lineItemId: $lineId, quantity: $quantity, restock: true", {
      lineId: line.id,
      quantity,
    })
  }
  for (const { variantId, quantity } of change.added) {
    await step(
      "orderEditAddVariant",
      "$variantId: ID!, $quantity: Int!",
      "variantId: $variantId, quantity: $quantity, allowDuplicates: true",
      { variantId: `gid://shopify/ProductVariant/${variantId}`, quantity },
    )
  }

  // Delivery: replace the line when the option or price differs.
  const delivery = start.shippingLines.filter((l) => l.stagedStatus !== "REMOVED")
  const sameDelivery =
    delivery.length === 1 &&
    delivery[0].title === change.deliveryTitle &&
    Number(delivery[0].price.shopMoney.amount) === change.deliveryCharge
  if (!sameDelivery) {
    for (const line of delivery) {
      if (line.id) await step("orderEditRemoveShippingLine", "$lineId: ID!", "shippingLineId: $lineId", { lineId: line.id })
    }
    await step("orderEditAddShippingLine", "$line: OrderEditAddShippingLineInput!", "shippingLine: $line", {
      line: { title: change.deliveryTitle, price: money(change.deliveryCharge) },
    })
  }

  let calc = await preview()
  const beforeDiscount = Number(calc.totalPriceSet.shopMoney.amount)
  if (change.discount > 0) {
    // Shopify only takes discounts per piece of one product, and takes percentage codes off after them. So aim for
    // the wanted amount after the code, on the line worth the most, and on the next ones if that isn't enough.
    const lines = [...calc.lineItems.nodes, ...calc.addedLineItems.nodes]
      .filter((l) => l.quantity > 0)
      .map((l) => {
        const unit = Number(l.originalUnitPriceSet.shopMoney.amount)
        const off = l.calculatedDiscountAllocations.reduce((t, a) => t + Number(a.allocatedAmountSet.shopMoney.amount), 0)
        const percent = l.calculatedDiscountAllocations.reduce((t, a) => t + (a.discountApplication.value.percentage ?? 0), 0)
        return { id: l.id, quantity: l.quantity, unit, percent, net: unit * l.quantity - off }
      })
      .sort((a, b) => b.net - a.net)
    let left = change.discount
    for (const line of lines) {
      if (left <= 0.004) break
      const part = Math.min(left, line.net)
      if (part <= 0) continue
      const perPiece = part >= line.net ? line.unit : part / (1 - line.percent / 100) / line.quantity
      await step(
        "orderEditAddLineItemDiscount",
        "$lineId: ID!, $discount: OrderEditAppliedDiscountInput!",
        "lineItemId: $lineId, discount: $discount",
        { lineId: line.id, discount: { description: DAKGHOR_DISCOUNT, fixedValue: money(round2(perPiece)) } },
      )
      left -= part
    }
    calc = await preview()
  }

  // Check before saving. A discount per piece can be a few paisa off; the round amount is what counts here.
  const shopifyTotal = Number(calc.totalPriceSet.shopMoney.amount)
  const total = round2(beforeDiscount - change.discount)
  if (Math.abs(shopifyTotal - total) > 0.1) throw new TotalMismatch(shopifyTotal)
  if (Math.abs(total - change.expectedTotal) > 0.1) throw new TotalMismatch(total)

  const commit = await graphql<{ orderEditCommit: { userErrors: Errors } }>(
    creds,
    token,
    `mutation Commit($id: ID!, $notify: Boolean!) {
      orderEditCommit(id: $id, notifyCustomer: $notify, staffNote: "Changed in DakghorOS") { userErrors { message } }
    }`,
    { id: start.id, notify },
  )
  userErrors(commit.orderEditCommit.userErrors)
  return total
}

/**
 * Shopify locks the products of an order that is "In progress" or "On hold". This opens it for `work` and puts it
 * back afterwards, also when the work fails. `note` says so if it couldn't be put back.
 */
export async function withOpenOrder<T>(
  creds: ShopifyCredentials,
  token: string,
  shopifyOrderId: number,
  stage: "pending" | "hold" | "processing",
  work: () => Promise<T>,
): Promise<{ result: T; note: string }> {
  if (stage === "pending") return { result: await work(), note: "" }
  await setFulfillmentStage(creds, token, shopifyOrderId, "pending")
  let note = ""
  let result: T
  try {
    result = await work()
  } finally {
    await setFulfillmentStage(creds, token, shopifyOrderId, stage).catch((e) => {
      console.error("[order stage]", e)
      note = ` Shopify could not put it back to ${stage === "hold" ? "On hold" : "In progress"}.`
    })
  }
  return { result, note }
}

// ---------- New orders ----------

export interface OrderCustomer {
  name: string
  phone: string
  email: string | null
  address: string
  city: string
  note: string | null
}

function shippingAddress(c: OrderCustomer) {
  return {
    ...nameParts(c.name),
    phone: c.phone,
    address1: c.address,
    address2: "",
    city: c.city || NO_CITY,
    zip: "",
    countryCode: "BD",
  }
}

const DUE_ON_FULFILLMENT = "gid://shopify/PaymentTermsTemplate/9"

/**
 * Creates the order, takes its products out of stock, and returns its Shopify ID. It is made as a draft first: the
 * products of an order an app makes in one go can't be edited in Shopify's admin, those of a finished draft can.
 * Shopify emails the confirmation by itself.
 */
export async function createOrder(
  creds: ShopifyCredentials,
  token: string,
  order: {
    source: "chat" | "phone"
    customer: OrderCustomer
    /** From findOrCreateCustomer. Without it Shopify may show the order without a name. */
    customerId: number | null
    lines: { variantId: number; quantity: number; unitPrice: number }[]
    deliveryTitle: string
    deliveryCharge: number
    code: CodeResult | null
    discount: number
    /** The total shown before saving. */
    expectedTotal: number
  },
): Promise<number> {
  const { customer, code, expectedTotal } = order
  const address = shippingAddress(customer)

  /** The products, with `amount` taken off after the code: from the line worth the most first. */
  function lineItems(amount: number) {
    let left = amount
    const share = 1 - (code?.percent ?? 0) / 100
    const off = new Map<number, number>()
    for (const l of [...order.lines].sort((a, b) => b.unitPrice * b.quantity - a.unitPrice * a.quantity)) {
      const part = Math.min(left, l.unitPrice * l.quantity * share)
      if (part <= 0.004) break
      off.set(l.variantId, share > 0 ? Math.min(l.unitPrice, round2(part / share / l.quantity)) : 0)
      left -= part
    }
    return order.lines.map((l) => {
      const each = off.get(l.variantId)
      return {
        variantId: `gid://shopify/ProductVariant/${l.variantId}`,
        quantity: l.quantity,
        ...(each
          ? {
              appliedDiscount: {
                title: DAKGHOR_DISCOUNT,
                description: DAKGHOR_DISCOUNT,
                valueType: "FIXED_AMOUNT",
                value: each,
                amountWithCurrency: money(each * l.quantity),
              },
            }
          : {}),
      }
    })
  }
  const input = (amount: number) => ({
    ...(order.customerId ? { purchasingEntity: { customerId: customerGid(order.customerId) } } : {}),
    email: customer.email,
    note: customer.note,
    tags: [SOURCE_TAGS[order.source]],
    // The shop charges no tax, and without this Shopify adds 15%.
    taxExempt: true,
    acceptAutomaticDiscounts: false,
    shippingAddress: address,
    billingAddress: address,
    lineItems: lineItems(amount),
    shippingLine: { title: order.deliveryTitle, priceWithCurrency: money(order.deliveryCharge) },
    ...(code ? { discountCodes: [code.code] } : {}),
    // Without these the order counts as paid. They come off again below.
    ...(expectedTotal > 0 ? { paymentTerms: { paymentTermsTemplateId: DUE_ON_FULFILLMENT } } : {}),
  })

  // A code with a limit can take off less once there is a discount too, so aim again until the total is right.
  let amount = order.discount
  let total = NaN
  for (let i = 0; i < 5; i++) {
    const data = await graphql<{
      draftOrderCalculate: { calculatedDraftOrder: { totalPriceSet: Money } | null; userErrors: Errors }
    }>(
      creds,
      token,
      `mutation Price($input: DraftOrderInput!) {
        draftOrderCalculate(input: $input) { calculatedDraftOrder { totalPriceSet { shopMoney { amount } } } userErrors { message } }
      }`,
      { input: input(amount) },
    )
    userErrors(data.draftOrderCalculate.userErrors)
    total = Number(data.draftOrderCalculate.calculatedDraftOrder?.totalPriceSet.shopMoney.amount ?? NaN)
    if (order.discount === 0 || !(Math.abs(total - expectedTotal) > 0.1)) break
    amount = Math.max(0, round2(amount + total - expectedTotal))
  }
  if (!(Math.abs(total - expectedTotal) <= 0.1)) throw new TotalMismatch(total)

  const made = await graphql<{ draftOrderCreate: { draftOrder: { id: string } | null; userErrors: Errors } }>(
    creds,
    token,
    `mutation Draft($input: DraftOrderInput!) { draftOrderCreate(input: $input) { draftOrder { id } userErrors { message } } }`,
    { input: input(amount) },
  )
  userErrors(made.draftOrderCreate.userErrors)
  const draftId = made.draftOrderCreate.draftOrder?.id
  if (!draftId) throw new ShopifyError("Shopify did not create the order.")

  let completed: { legacyResourceId: string; paymentTerms: { id: string } | null } | null | undefined
  try {
    const data = await graphql<{
      draftOrderComplete: { draftOrder: { order: typeof completed } | null; userErrors: Errors }
    }>(
      creds,
      token,
      `mutation Complete($id: ID!) {
        draftOrderComplete(id: $id) { draftOrder { order { legacyResourceId paymentTerms { id } } } userErrors { message } }
      }`,
      { id: draftId },
    )
    userErrors(data.draftOrderComplete.userErrors)
    completed = data.draftOrderComplete.draftOrder?.order
    if (!completed) throw new ShopifyError("Shopify did not create the order.")
  } catch (e) {
    // It may have become an order although the answer got lost. Shopify never deletes that one with its draft.
    completed = await orderOfDraft(creds, token, draftId)
    if (!completed) throw e
  }
  if (completed.paymentTerms) {
    // Cash on delivery, like an order from the website, not an invoice with a due date.
    await graphql(
      creds,
      token,
      `mutation NoTerms($id: ID!) { paymentTermsDelete(input: { paymentTermsId: $id }) { userErrors { message } } }`,
      { id: completed.paymentTerms.id },
    ).catch((e) => console.error("[payment terms]", e))
  }
  return Number(completed.legacyResourceId)
}

/** The order a draft became. A draft that didn't become one is thrown away, so it can't be finished by accident. */
async function orderOfDraft(creds: ShopifyCredentials, token: string, id: string) {
  const { draftOrder } = await graphql<{
    draftOrder: { order: { legacyResourceId: string; paymentTerms: { id: string } | null } | null } | null
  }>(creds, token, `query Draft($id: ID!) { draftOrder(id: $id) { order { legacyResourceId paymentTerms { id } } } }`, { id })
  if (draftOrder?.order) return draftOrder.order
  await graphql(creds, token, `mutation Drop($id: ID!) { draftOrderDelete(input: { id: $id }) { deletedId } }`, { id }).catch((e) =>
    console.error("[draft]", e),
  )
  return null
}

// ---------- Customer details ----------

export async function updateOrderCustomer(
  creds: ShopifyCredentials,
  token: string,
  shopifyOrderId: number,
  customer: OrderCustomer,
): Promise<void> {
  const data = await graphql<{ orderUpdate: { userErrors: Errors } }>(
    creds,
    token,
    `mutation Customer($input: OrderInput!) { orderUpdate(input: $input) { userErrors { message } } }`,
    {
      input: {
        id: orderGid(shopifyOrderId),
        email: customer.email ?? "",
        note: customer.note ?? "",
        shippingAddress: shippingAddress(customer),
      },
    },
  )
  userErrors(data.orderUpdate.userErrors)
}

// ---------- bKash money ----------

/**
 * Records part of the money. Shopify's GraphQL API only takes part payments on its Plus plan; the older REST API
 * takes them on every plan.
 */
export async function recordBkashPayment(
  creds: ShopifyCredentials,
  token: string,
  shopifyOrderId: number,
  amount: number,
): Promise<void> {
  const res = await fetch(`https://${creds.storeDomain}/admin/api/2026-10/orders/${shopifyOrderId}/transactions.json`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Shopify-Access-Token": token },
    body: JSON.stringify({
      transaction: { kind: "sale", status: "success", source: "external", gateway: "bKash", amount: amount.toFixed(2), currency: "BDT" },
    }),
    cache: "no-store",
  })
  if (res.ok) return
  const text = await res.text()
  console.error("[bkash payment]", res.status, text.slice(0, 500))
  throw new ShopifyError(`Shopify did not take the payment (${res.status}).`)
}

/** Records money sent back to the customer by bKash. `notify` lets Shopify email them about it. */
export async function recordBkashRefund(
  creds: ShopifyCredentials,
  token: string,
  shopifyOrderId: number,
  amount: number,
  notify: boolean,
): Promise<void> {
  const id = orderGid(shopifyOrderId)
  const read = await graphql<{
    order: {
      transactions: { id: string; kind: string; status: string; gateway: string; amountSet: Money; parentTransaction: { id: string } | null }[]
    } | null
  }>(
    creds,
    token,
    `query Payments($id: ID!) {
      order(id: $id) { transactions(first: 50) { id kind status gateway amountSet { shopMoney { amount } } parentTransaction { id } } }
    }`,
    { id },
  )
  const all = (read.order?.transactions ?? []).filter((t) => t.status === "SUCCESS")
  let left = amount
  const transactions = []
  for (const paid of all.filter((t) => t.kind === "SALE" || t.kind === "CAPTURE").reverse()) {
    const back = all
      .filter((t) => t.kind === "REFUND" && t.parentTransaction?.id === paid.id)
      .reduce((s, t) => s + Number(t.amountSet.shopMoney.amount), 0)
    const part = round2(Math.min(left, Number(paid.amountSet.shopMoney.amount) - back))
    if (part <= 0) continue
    transactions.push({ orderId: id, parentId: paid.id, gateway: paid.gateway, kind: "REFUND", amount: part.toFixed(2) })
    left = round2(left - part)
  }
  if (left > 0) throw new ShopifyError(`Shopify only knows of Tk ${amount - left} to send back.`)
  const data = await graphql<{ refundCreate: { userErrors: Errors } }>(
    creds,
    token,
    `mutation Refund($input: RefundInput!, $key: String!) {
      refundCreate(input: $input) @idempotent(key: $key) { userErrors { message } }
    }`,
    { input: { orderId: id, notify, note: "Sent back by bKash", transactions }, key: crypto.randomUUID() },
  )
  userErrors(data.refundCreate.userErrors)
}
