/** Everything a customer can be told about, with the built-in texts. Shared by the server and the browser. */

export type Channel = "email" | "sms"
export const CHANNELS: Channel[] = ["email", "sms"]
export const isChannel = (v: unknown): v is Channel => CHANNELS.includes(v as Channel)

/** The details a text can use, written as {name}. */
export const DETAILS = {
  name: "Customer's name",
  order: "Order number",
  total: "Order total",
  to_pay: "Money to pay on delivery, empty when it's paid",
  paid: "Money received by bKash, empty when there is none",
  address: "Delivery address",
  phone: "Customer's phone number",
  tracking: "Link to follow the parcel, empty before it's booked",
  refund: "Money sent back, empty when there is none",
  coupon: "Coupon code, empty when the customer gets none",
  shop: "Your shop's name",
  items: "The products with their prices, on its own line (email only)",
} as const
export type Detail = keyof typeof DETAILS
export type Details = Record<Exclude<Detail, "items">, string>

export interface NotificationEvent {
  id: string
  label: string
  /** When the customer gets it. */
  when: string
  email: { subject: string; body: string } | null
  sms: string
  /** The details that only this event has, besides the ones every order has. */
  extra: Detail[]
}

const COMMON: Detail[] = ["name", "order", "total", "to_pay", "paid", "address", "phone", "shop"]
export const eventDetails = (event: NotificationEvent, channel: Channel): Detail[] => [
  ...COMMON,
  ...event.extra,
  ...(channel === "email" ? (["items"] as const) : []),
]

export const EVENTS: NotificationEvent[] = [
  {
    id: "order_placed",
    label: "Order placed",
    when: "A new order comes in, from the website, chat or phone.",
    email: null, // Shopify sends this one, and it can't be switched off there.
    sms: `প্রিয় {name}, আপনার অর্ডার {order} আমরা পেয়েছি।
মোট {total}। ধন্যবাদ, {shop}`,
    extra: [],
  },
  {
    id: "order_hold",
    label: "Order on hold",
    when: "You put an order on hold.",
    email: {
      subject: "Your order {order} is on hold",
      body: `# Your order is on hold

Hi {name},

We have your order {order}, but we need a little more time before we can send it. You don't have to do anything. We'll email you as soon as it's on its way.

If you have a question, just reply to this email.

{items}`,
    },
    sms: `প্রিয় {name}, আপনার অর্ডার {order} পাঠাতে একটু সময় লাগছে। পাঠানো হলেই জানাব। {shop}`,
    extra: [],
  },
  {
    id: "order_sent",
    label: "Parcel booked with the courier",
    when: "You press Send and Steadfast accepts the parcel.",
    email: {
      subject: "Your order {order} is on its way",
      body: `# Your order is on its way

Hi {name},

We've packed your order {order} and given it to our courier, Steadfast. The rider will call you on {phone} before delivery, so please keep your phone on.

Please keep **{to_pay}** ready for the rider.

{tracking}

{items}

**Delivery address**
{address}`,
    },
    sms: `প্রিয় {name}, আপনার অর্ডার {order} কুরিয়ারে দেওয়া হয়েছে।
ডেলিভারির সময় {to_pay} দেবেন।
ট্র্যাক করুন: {tracking}
{shop}`,
    extra: ["tracking"],
  },
  {
    id: "order_changed",
    label: "Order changed",
    when: "The products, price or delivery of an order change.",
    email: {
      subject: "Your order {order} was changed",
      body: `# Your order was changed

Hi {name},

We've updated your order {order}. This is how it looks now:

{items}

To pay on delivery: **{to_pay}**

If something isn't right, just reply to this email.`,
    },
    sms: `প্রিয় {name}, আপনার অর্ডার {order} পরিবর্তন করা হয়েছে। নতুন মোট {total}।
ডেলিভারির সময় দেবেন {to_pay}।
{shop}`,
    extra: [],
  },
  {
    id: "payment_received",
    label: "bKash payment received",
    when: "You record a bKash payment, for the whole order or a part of it.",
    email: {
      subject: "We received your payment for {order}",
      body: `# Thank you, we received your payment

Hi {name},

We received **{paid}** by bKash for your order {order}.

Left to pay on delivery: **{to_pay}**

{items}`,
    },
    sms: `প্রিয় {name}, অর্ডার {order} এর জন্য বিকাশে {paid} পেয়েছি।
বাকি {to_pay} ডেলিভারির সময় দেবেন।
ধন্যবাদ, {shop}`,
    extra: [],
  },
  {
    id: "order_complete",
    label: "Order delivered",
    when: "Steadfast delivered the parcel, or you set the order to Complete.",
    email: {
      subject: "Your order {order} was delivered",
      body: `# Delivered. We hope you love it!

Hi {name},

Your order {order} was delivered. Thank you for shopping with {shop}!

A small gift for your next order: use the code **{coupon}** at checkout.

If something is wrong with your order, reply to this email and we'll help you.

{items}`,
    },
    sms: `প্রিয় {name}, আপনার অর্ডার {order} ডেলিভারি হয়েছে।
পরের অর্ডারে ছাড় পেতে কোড: {coupon}
ধন্যবাদ, {shop}`,
    extra: ["coupon"],
  },
  {
    id: "order_cancelled",
    label: "Order cancelled",
    when: "An order is cancelled before it was sent.",
    email: {
      subject: "Your order {order} was cancelled",
      body: `# Your order was cancelled

Hi {name},

Your order {order} was cancelled, so nothing will be delivered and you don't have to pay anything.

We'll send your **{refund}** back by bKash.

Didn't ask for this? Reply to this email and we'll help you.

{items}`,
    },
    sms: `প্রিয় {name}, আপনার অর্ডার {order} বাতিল করা হয়েছে।
আপনার {refund} বিকাশে ফেরত পাঠানো হবে।
{shop}`,
    extra: ["refund"],
  },
  {
    id: "parcel_returned",
    label: "Parcel not delivered",
    when: "A parcel that was sent is refused or couldn't be delivered.",
    email: {
      subject: "We couldn't deliver your order {order}",
      body: `# We couldn't deliver your order

Hi {name},

The courier couldn't deliver your order {order}, so the parcel is coming back to us and the order was cancelled.

We'll send **{refund}** back by bKash. The delivery charge is not included, because the parcel was already sent.

Still want it? Reply to this email and we'll send it again.

{items}`,
    },
    sms: `প্রিয় {name}, আপনার অর্ডার {order} ডেলিভারি করা যায়নি, তাই বাতিল করা হয়েছে।
{refund} বিকাশে ফেরত পাঠানো হবে।
আবার নিতে চাইলে আমাদের জানান। {shop}`,
    extra: ["refund"],
  },
  {
    id: "parcel_partial",
    label: "Parcel partly delivered",
    when: "The customer kept some of the products and gave the rest back to the rider.",
    email: {
      subject: "A part of your order {order} came back",
      body: `# A part of your order came back

Hi {name},

The courier told us that you kept some products of your order {order} and gave the others back.

If that's not right, reply to this email and we'll look into it. Thank you for shopping with {shop}!`,
    },
    sms: `প্রিয় {name}, আপনার অর্ডার {order} এর কিছু পণ্য ফেরত এসেছে। কোনো ভুল হলে আমাদের জানান। {shop}`,
    extra: [],
  },
  {
    id: "refund_sent",
    label: "Refund sent",
    when: "You sent the money back by bKash and pressed \"I've sent it\".",
    email: {
      subject: "Your refund for {order} was sent",
      body: `# Your refund was sent

Hi {name},

We sent **{refund}** back to you by bKash for your order {order}.

If it hasn't arrived, reply to this email and we'll check it.`,
    },
    sms: `প্রিয় {name}, অর্ডার {order} এর {refund} বিকাশে ফেরত পাঠানো হয়েছে। {shop}`,
    extra: ["refund"],
  },
]

export const findEvent = (id: unknown) => EVENTS.find((e) => e.id === id) ?? null
/** For the history, where an event may no longer exist. */
export const eventLabel = (id: string) => findEvent(id)?.label ?? id

/** What sends by itself so far. A switch stays locked until its message really goes out. */
const LIVE: Record<Channel, string[]> = { email: [], sms: ["order_placed"] }
export const isLive = (event: string, channel: Channel) => LIVE[channel].includes(event)

export const defaultText = (event: NotificationEvent, channel: Channel) =>
  channel === "sms" ? { subject: "", body: event.sms } : (event.email ?? { subject: "", body: "" })

export const SUBJECT_MAX = 150
export const BODY_MAX: Record<Channel, number> = { email: 5000, sms: 600 }
