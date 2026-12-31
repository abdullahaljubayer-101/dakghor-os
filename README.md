# 📦 DakghorOS

I run an online shop, and every day I was copying orders from Shopify into Steadfast by hand, printing invoices one by one, and checking which parcels got delivered. DakghorOS puts all of that in one place.

## ✨ What it does

- 🧭 A dashboard layout with a sidebar: **Dashboard** (orders to send, in delivery, money waiting for payout, last payout, this month), **Orders**, **Customers**, **Inventory**, **Notifications**, **Marketing**, **Finance** and **Settings**.
- 🛍️ **Fetch Orders** pulls orders from Shopify. The first time it brings in everything, after that only new orders. New orders also come in on their own the moment they are placed, and an order cancelled in Shopify turns Cancelled here if it is not booked yet. Fulfilled orders come in as Complete, paid ones as Paid (COD) or Paid (bKash).
- 🚚 **Send** books one order from its own row, or all the selected ones in one go, as Steadfast parcels (COD is the order total, or 0 when it's already paid). For an order with any discount, the COD Steadfast collects (and the printed sticker) is rounded up to the next multiple of 5, e.g. Tk 1,588.80 becomes Tk 1,590. DakghorOS and Shopify keep the exact total.
- 🔄 **Sync Order Status** runs by itself every 3 hours, or when you press it. It checks Pending and Processing orders in Steadfast. Delivered ones become Complete and get fulfilled + delivered in Shopify, cancelled, partly delivered or deleted ones get cancelled in both.
- 💰 **Payments sync automatically.** Sync Order Status also reads your Steadfast payouts. Once Steadfast pays a payout, its delivered orders turn Paid (COD) in DakghorOS and Shopify. The Finance page lists every payout (collected, delivery charge, COD charge, what you received) and the parcels in it.
- 🧱 **Inventory** keeps products and stock the same as in Shopify. Add, edit and archive products with photos, prices and costs, write down purchases and what arrived, and get a warning when something runs low. A cancelled parcel goes back into stock only after I press Received.
- 🖨️ **Print** sends a 50 x 80 mm invoice sticker straight to a Bluetooth thermal printer from Chrome (for Processing orders, then it says Reprint).
- 🔗 Every order shows its Steadfast consignment ID, one click opens it in Steadfast.
- 💸 Delivery charge comes in from Shopify (Inside Dhaka, Sub Area of Dhaka, Outside Dhaka or Free Delivery). You can switch the delivery option or give a discount, by amount or by typing the new total, and the new total is what Steadfast collects.
- ✏️ **Edit an order** until it is delivered: add or remove products, change how many, fix the customer's name, phone or address. Shopify and the stock change with it. Steadfast can't be updated from outside, so if the parcel is already booked the order page shows what to change there.
- 📞 **New order** for customers who order in chat or by phone. It is made in Shopify too, and a returning customer is found by their phone number.
- 👥 **Customers** is the same list as in Shopify, and changes go both ways. A customer is known by their email or phone number, exactly like Shopify does it, so an order with another name or address still goes to the same customer and their name stays as it is.
- 📱 Money sent by bKash can cover a part of the order, and the rider collects only what is left.
- ↩️ If a customer refuses the parcel, the delivery charge is kept from the money they paid by bKash and only the rest is refunded. An order with free delivery keeps the usual charge of its area.
- 🔄 Changes you make in DakghorOS go to Shopify too wherever Shopify allows it: delivery and discount, Hold, Processing (shown as In progress), Pending, Complete, Cancelled and marking an order Paid.
- 👀 Paid, edited or cancelled an order in Shopify itself? It shows up here within seconds, also for an order that is already booked (the Dashboard then says what to change in Steadfast). Every sync looks for missed changes too, and every order is checked once more right before it's booked, so the rider never collects money that was already paid.
- ✉️ Customer emails come in from Shopify and go to Steadfast with the parcel.
- 🔔 **Notifications** has the email and SMS text for every step of an order, with a live preview, a test email and a history of what arrived or bounced. Every new order can get a confirmation SMS in Bangla by itself, once, and a failed one can be sent again. The other steps (on hold, booked, changed, paid by bKash, delivered, cancelled, returned, refunded) go out by email, and by SMS when the customer has no email or it bounces. Every message has its own switch and goes out right away, day or night. Shopify only sends the order confirmation, because that one can't be switched off there. DakghorOS also spots typing mistakes in email addresses, like gmail.con.
- 📣 **Marketing** sends campaigns by email (Brevo), SMS (Green Web) or both. Pick a customer group, write the text, add products from the shop with one click, see the preview and the cost, try it on yourself, then send it now or plan it. Big email campaigns go out 300 a day because that's Brevo's free limit, and marketing SMS only between 9 AM and 8 PM. Every message has a stop link, and a stop only counts for that channel. The results show who opened, clicked, stopped, and how many orders came within 7 days.
- ✅ Bulk update payment status (Unpaid, Paid (bKash), Paid (COD)) and order status (Pending, Hold, Processing, Complete, Cancelled). Setting Complete or Cancelled updates Shopify too.
- 💳 Payment status follows Shopify too: cancelled orders become Voided (never paid) or Refunded (paid), and partly refunded orders show Partially refunded. Picking Voided or Refunded cancels the order in Shopify, which voids or refunds it. Filter the list by order status and payment status.
- ⚙️ Settings in five tabs: Profile (your photo, name, email), Business (logo, name, website, invoice footer), Integrations (Shopify, Steadfast, Resend, Brevo and Green Web, with step-by-step setup help), Backups and Security (change your password with your current one, or get a reset link). Your photo and logo show in the sidebar.
- 💾 Every night the whole database is saved to private storage, and you can download any backup or make one yourself in Settings.
- 📅 The orders list shows when each order was placed (from Shopify, in Bangladesh time).
- 🗂️ **Old orders** from before Shopify (the old website and the courier exports) sit next to the new ones. They can only be looked at. Every order page also lists the customer's other orders.
- 📱 Works on phones too.

## 🧰 Tech stack

- Next.js 16 (App Router, Server Actions, Cache Components)
- Tailwind CSS 4 and shadcn/ui
- Supabase (Auth and Postgres with row level security)
- Shopify Admin GraphQL API, the Steadfast Courier API, Resend for order emails, Brevo for marketing emails and Green Web for SMS
- Web Bluetooth (TSPL commands) for printing
- Hosted on Vercel (Schedules for the nightly job, payouts and campaigns, private Blob storage for backups)

## 🔒 How data is kept safe

- It is made for one shop with one login, so sign-ups are closed. Postgres row level security keeps the data closed to everyone else.
- Shopify's and Resend's webhooks are checked by their signature, Brevo's by a secret token, and the scheduled jobs have no public address.
- API secrets are encrypted with AES-256-GCM before they are saved, and they never reach the browser.

## 🚀 Run it locally

```bash
npm install
cp .env.example .env.local   # fill in your Supabase URL, publishable key and an encryption key
npm run dev
```

Generate the encryption key with `openssl rand -base64 32`. Bluetooth printing needs Google Chrome on a computer or an Android phone.

---

Made by **Abdullah Al Jubayer** · [GitHub](https://github.com/abdullahaljubayer-101) · [Portfolio](https://abdullahaljubayer.com)
