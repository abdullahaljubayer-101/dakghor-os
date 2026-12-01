import type { Metadata } from "next"
import { Suspense } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"

import { SettingsForms } from "./settings-forms"

export const metadata: Metadata = { title: "Settings" }

export default function SettingsPage() {
  return (
    <div className="mx-auto grid max-w-2xl gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">Your business, your account and your API connections.</p>
      </div>
      <Suspense
        fallback={
          <div className="grid gap-6">
            {Array.from({ length: 4 }, (_, i) => (
              <Skeleton key={i} className="h-56 w-full" />
            ))}
          </div>
        }
      >
        <SettingsContent />
      </Suspense>
    </div>
  )
}

async function SettingsContent() {
  const { supabase, user, business } = await requireBusiness()
  const { data: secrets } = await supabase
    .from("business_secrets")
    .select("shopify_client_secret, steadfast_api_key, steadfast_secret_key")
    .eq("business_id", business.id)
    .maybeSingle()

  return (
    <SettingsForms
      business={{
        name: business.name,
        website: business.website ?? "",
        invoiceFooter: business.invoice_footer ?? "",
        ownerName: business.owner_name,
        email: user.email ?? "",
        pendingEmail: user.new_email ?? null,
        shopifyStoreDomain: business.shopify_store_domain ?? "",
        shopifyClientId: business.shopify_client_id ?? "",
        shopifyConnected: business.shopify_connected,
        steadfastConnected: business.steadfast_connected,
        // Only whether a secret is saved is sent to the browser, never the secret itself.
        hasShopifySecret: Boolean(secrets?.shopify_client_secret),
        hasSteadfastKeys: Boolean(secrets?.steadfast_api_key && secrets?.steadfast_secret_key),
      }}
    />
  )
}
