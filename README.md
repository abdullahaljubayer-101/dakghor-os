# 📦 DakghorOS

I run an online shop, and every day I was copying orders from Shopify into Steadfast by hand, printing invoices one by one, and checking which parcels got delivered. DakghorOS puts all of that in one place.

## ✨ What it does

- 🛍️ **Fetch Orders** pulls orders from Shopify. The first time it brings in everything, after that only new orders.
- 🚚 **Send** books the selected orders as Steadfast parcels in one go (COD is the order total, or 0 when paid with bKash).
- 🔄 **Sync Status from Steadfast** checks every Processing order and marks it Complete or Cancelled.
- 🖨️ **Print** sends a 50 x 80 mm invoice sticker straight to a Bluetooth thermal printer from Chrome.
- ✅ Bulk update payment status (Unpaid, Paid (bKash), Paid (COD)) and order status (Pending, Hold, Processing, Complete, Cancelled).
- ⚙️ Settings for business info, owner info, password, and the Shopify and Steadfast API keys.
- 📱 Works on phones too.

## 🧰 Tech stack

- Next.js 16 (App Router, Server Actions, Cache Components)
- Tailwind CSS 4 and shadcn/ui
- Supabase (Auth and Postgres with row level security)
- Shopify Admin GraphQL API and the Steadfast Courier API
- Web Bluetooth (TSPL commands) for printing
- Hosted on Vercel

## 🔒 How data is kept safe

- Every account is one business, and Postgres row level security keeps each business's orders separate.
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
