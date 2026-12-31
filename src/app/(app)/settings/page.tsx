import type { Metadata } from "next"
import { Suspense } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { requireBusiness } from "@/lib/dal"

import { SettingsForms } from "./settings-forms"
import { isSettingsTab, type SettingsTab } from "./settings-tabs"

export const metadata: Metadata = { title: "Settings" }

export default function SettingsPage({ searchParams }: PageProps<"/settings">) {
  return (
    <div className="mx-auto grid w-full max-w-5xl min-w-0 grid-cols-1 gap-6 [&>*]:min-w-0">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="text-sm text-muted-foreground">Your profile, your business and your connections.</p>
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
        <SettingsContent searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

async function SettingsContent({ searchParams }: { searchParams: PageProps<"/settings">["searchParams"] }) {
  const { tab } = await searchParams
  const initialTab: SettingsTab = isSettingsTab(tab) ? tab : "profile"
  const { supabase, user, business } = await requireBusiness()
  const [{ data: secrets }, { data: runs }] = await Promise.all([
    supabase
      .from("business_secrets")
      .select("shopify_client_secret, steadfast_api_key, steadfast_secret_key, resend_api_key, greenweb_token, brevo_api_key")
      .eq("business_id", business.id)
      .maybeSingle(),
    supabase
      .from("job_runs")
      .select("id, job, ok, message, file, file_bytes, finished_at")
      .eq("business_id", business.id)
      .order("finished_at", { ascending: false })
      .limit(100), // two jobs a night and eight payout checks a day: ten days
  ])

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
        resendConnected: business.resend_connected,
        orderEmailFrom: business.order_email_from ?? "",
        hasResendKey: Boolean(secrets?.resend_api_key),
        greenWebConnected: business.greenweb_connected,
        hasGreenWebToken: Boolean(secrets?.greenweb_token),
        brevoConnected: business.brevo_connected,
        marketingEmailFrom: business.marketing_email_from ?? "",
        hasBrevoKey: Boolean(secrets?.brevo_api_key),
        logoUrl: business.logo_url,
        avatarUrl: business.owner_avatar_url,
      }}
      runs={runs ?? []}
      initialTab={initialTab}
    />
  )
}
