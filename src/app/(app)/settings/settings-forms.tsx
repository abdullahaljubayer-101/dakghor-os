"use client"

import {
  BuildingIcon,
  CheckCircle2Icon,
  CheckIcon,
  ChevronDownIcon,
  CircleDashedIcon,
  CopyIcon,
  DatabaseBackupIcon,
  ExternalLinkIcon,
  Loader2Icon,
  PlugIcon,
  ShieldIcon,
  UserIcon,
} from "lucide-react"
import { useActionState, useEffect, useRef, useState, useTransition, type ReactNode } from "react"
import { toast } from "sonner"

import { FormError, FormField } from "@/components/form-field"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { SHOPIFY_SCOPES } from "@/lib/integrations/shopify-scopes"
import type { FormState } from "@/lib/validation"

import {
  saveBrevoAction,
  saveGreenWebAction,
  saveResendAction,
  saveShopifyAction,
  saveSteadfastAction,
  sendPasswordResetAction,
  updateBusinessAction,
  updateOwnerAction,
  updatePasswordAction,
} from "./actions"
import { BackupNowButton, JobRunList, type JobRun } from "./backups-tab"
import { ImageUpload } from "./image-upload"
import { isSettingsTab, SETTINGS_TABS, type SettingsTab } from "./settings-tabs"

interface SettingsData {
  name: string
  website: string
  invoiceFooter: string
  ownerName: string
  email: string
  pendingEmail: string | null
  shopifyStoreDomain: string
  shopifyClientId: string
  shopifyConnected: boolean
  steadfastConnected: boolean
  hasShopifySecret: boolean
  hasSteadfastKeys: boolean
  resendConnected: boolean
  orderEmailFrom: string
  hasResendKey: boolean
  greenWebConnected: boolean
  hasGreenWebToken: boolean
  brevoConnected: boolean
  marketingEmailFrom: string
  hasBrevoKey: boolean
  logoUrl: string | null
  avatarUrl: string | null
}

type Action = (prev: FormState, formData: FormData) => Promise<FormState>

/** Title and description on the left, the form on the right (stacked on phones). */
function Section({
  title,
  description,
  badge,
  children,
}: {
  title: string
  description?: ReactNode
  badge?: ReactNode
  children: ReactNode
}) {
  return (
    <section className="grid gap-4 border-b py-8 first:pt-2 last:border-b-0 md:grid-cols-[minmax(0,15rem)_1fr] md:gap-10">
      <div className="grid min-w-0 content-start gap-1.5 [overflow-wrap:anywhere]">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="font-semibold">{title}</h2>
          {badge}
        </div>
        {description && <div className="text-sm text-muted-foreground">{description}</div>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  )
}

/** A section with its own form, inline errors and a success toast. */
function SettingsCard({
  title,
  description,
  action,
  submitLabel,
  badge,
  resetOnSuccess,
  intro,
  footer,
  children,
}: {
  title: string
  description: ReactNode
  action: Action
  submitLabel: string
  badge?: ReactNode
  resetOnSuccess?: boolean
  /** Shown above the fields, e.g. setup steps. */
  intro?: ReactNode
  /** Shown left of the save button. */
  footer?: ReactNode
  children: (state: FormState) => ReactNode
}) {
  const [state, formAction, pending] = useActionState(action, {})
  const formRef = useRef<HTMLFormElement>(null)

  useEffect(() => {
    if (state.success) {
      toast.success(state.success)
      if (resetOnSuccess) formRef.current?.reset()
    }
  }, [state, resetOnSuccess])

  return (
    <Section title={title} description={description} badge={badge}>
      <form ref={formRef} action={formAction} className="grid max-w-xl gap-4">
        {intro}
        <FormError message={state.error} />
        {children(state)}
        <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
          {footer && <div className="mr-auto">{footer}</div>}
          <Button type="submit" disabled={pending}>
            {pending && <Loader2Icon className="animate-spin" />}
            {pending ? "Saving…" : submitLabel}
          </Button>
        </div>
      </form>
    </Section>
  )
}

function ConnectionBadge({ connected }: { connected: boolean }) {
  return connected ? (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700 ring-1 ring-emerald-600/20 ring-inset">
      <CheckCircle2Icon className="size-3.5" />
      Connected
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
      <CircleDashedIcon className="size-3.5" />
      Not connected
    </span>
  )
}

const TAB_META: Record<SettingsTab, { label: string; icon: typeof UserIcon }> = {
  profile: { label: "Profile", icon: UserIcon },
  business: { label: "Business", icon: BuildingIcon },
  integrations: { label: "Integrations", icon: PlugIcon },
  backups: { label: "Backups", icon: DatabaseBackupIcon },
  security: { label: "Security", icon: ShieldIcon },
}

export function SettingsForms({
  business,
  runs,
  initialTab,
}: {
  business: SettingsData
  runs: JobRun[]
  initialTab: SettingsTab
}) {
  const [tab, setTab] = useState<SettingsTab>(initialTab)
  function choose(value: unknown) {
    if (!isSettingsTab(value)) return
    setTab(value)
    // Keep the tab in the address so a reload or a shared link opens it.
    const url = new URL(location.href)
    url.searchParams.set("tab", value)
    history.replaceState(null, "", url)
  }

  return (
    <Tabs value={tab} onValueChange={choose} className="min-w-0 gap-0">
      {/* On phones the tab row scrolls sideways instead of widening the page (which made iOS zoom in). */}
      <TabsList
        variant="line"
        className="h-auto w-full max-w-full min-w-0 justify-start gap-4 overflow-x-auto overflow-y-hidden border-b px-0 pb-0 [scrollbar-width:none]"
      >
        {SETTINGS_TABS.map((value) => {
          const { label, icon: Icon } = TAB_META[value]
          return (
            <TabsTrigger
              key={value}
              value={value}
              className="flex-none rounded-none border-0 border-b-2 border-transparent px-1 pb-2.5 data-active:border-foreground"
            >
              <Icon />
              {label}
            </TabsTrigger>
          )
        })}
      </TabsList>

      <TabsContent value="profile" className="pt-4">
        <Section title="Profile picture" description="Shown next to your name in the sidebar.">
          <ImageUpload
            kind="avatar"
            url={business.avatarUrl}
            fallback={business.ownerName || business.email}
            hint="PNG, JPG or WebP. It's cropped to a square."
          />
        </Section>
        {ownerSection(business)}
      </TabsContent>

      <TabsContent value="business" className="pt-4">
        <Section title="Logo" description="Shown at the top of the sidebar and on the phone menu.">
          <ImageUpload
            kind="logo"
            url={business.logoUrl}
            fallback={business.name}
            hint="PNG, JPG or WebP. A square logo looks best."
          />
        </Section>
        {businessSection(business)}
      </TabsContent>

      <TabsContent value="integrations" className="pt-4">
        {integrationSections(business)}
      </TabsContent>

      <TabsContent value="backups" className="pt-4">
        <Section
          title="Backups"
          description="Your whole database is saved every night at about 3 AM in private storage, apart from the database. The last 30 days are kept, plus the first backup of every month."
        >
          <div className="grid max-w-xl gap-4">
            <div>
              <BackupNowButton />
            </div>
            <JobRunList runs={runs.filter((r) => r.job === "backup")} empty="No backups yet." />
          </div>
        </Section>
        <Section
          title="Shopify check"
          description="New orders come in on their own as soon as they're placed. Every night DakghorOS also checks that none was missed or changed in Shopify."
        >
          <div className="max-w-xl">
            <JobRunList runs={runs.filter((r) => r.job === "shopify").slice(0, 5)} empty="Not run yet." />
          </div>
        </Section>
        <Section
          title="Order sync"
          description="Every 3 hours Sync Order Status runs by itself: delivered and returned parcels, and new Steadfast payouts."
        >
          <div className="max-w-xl">
            <JobRunList runs={runs.filter((r) => r.job === "payouts").slice(0, 5)} empty="Not run yet." />
          </div>
        </Section>
      </TabsContent>

      <TabsContent value="security" className="pt-4">
        {passwordSection(business.email)}
      </TabsContent>
    </Tabs>
  )
}

function businessSection(business: SettingsData) {
  return (
    <SettingsCard
      title="Business info"
      description="The website and footer are printed on your invoices."
      action={updateBusinessAction}
      submitLabel="Save"
    >
      {(s) => (
        <>
          <FormField
            id="name"
            label="Company name"
            defaultValue={business.name}
            required
            maxLength={120}
            error={s.fieldErrors?.name}
          />
          <FormField
            id="website"
            label="Website (optional)"
            placeholder="e.g. lumpybumpy.shop"
            defaultValue={business.website}
            maxLength={200}
            error={s.fieldErrors?.website}
          />
          <FormField
            id="invoiceFooter"
            label="Invoice footer (optional)"
            placeholder="e.g. Thank you for shopping with us!"
            defaultValue={business.invoiceFooter}
            maxLength={200}
            error={s.fieldErrors?.invoiceFooter}
          />
        </>
      )}
    </SettingsCard>
  )
}

function ownerSection(business: SettingsData) {
  return (
    <SettingsCard
      title="Your info"
      description="Changing your email sends confirmation links to both addresses."
      action={updateOwnerAction}
      submitLabel="Save"
    >
      {(s) => (
        <>
          <FormField
            id="ownerName"
            label="Your name"
            defaultValue={business.ownerName}
            required
            maxLength={120}
            error={s.fieldErrors?.ownerName}
          />
          <FormField
            id="email"
            label="Email"
            type="email"
            defaultValue={business.email}
            required
            error={s.fieldErrors?.email}
            hint={business.pendingEmail ? `Waiting for confirmation of ${business.pendingEmail}.` : undefined}
          />
        </>
      )}
    </SettingsCard>
  )
}

function passwordSection(email: string) {
  return (
    <SettingsCard
      title="Password"
      description="To change it, enter your current password first. Forgot it? We'll email you a link to set a new one."
      action={updatePasswordAction}
      submitLabel="Change password"
      resetOnSuccess
      footer={<ForgotCurrentPassword email={email} />}
    >
      {(s) => (
        <>
          <FormField
            id="currentPassword"
            label="Current password"
            type="password"
            autoComplete="current-password"
            required
            error={s.fieldErrors?.currentPassword}
          />
          <FormField
            id="password"
            label="New password"
            type="password"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={72}
            hint="At least 8 characters."
            error={s.fieldErrors?.password}
          />
          <FormField
            id="confirmPassword"
            label="Confirm new password"
            type="password"
            autoComplete="new-password"
            required
            error={s.fieldErrors?.confirmPassword}
          />
        </>
      )}
    </SettingsCard>
  )
}

function ForgotCurrentPassword({ email }: { email: string }) {
  const [pending, start] = useTransition()
  return (
    <button
      type="button"
      disabled={pending}
      className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline disabled:opacity-60"
      onClick={() =>
        start(async () => {
          const result = await sendPasswordResetAction()
          if (result.ok) toast.success(result.message, { duration: 10000 })
          else toast.error(result.message)
        })
      }
      title={`Sends a reset link to ${email}`}
    >
      {pending && <Loader2Icon className="size-3.5 animate-spin" />}
      Forgot your current password?
    </button>
  )
}

/** The permissions the Shopify app needs, in the comma-separated form the Dev Dashboard expects. */
function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-0.5 font-medium text-foreground underline underline-offset-4"
    >
      {children}
      <ExternalLinkIcon className="size-3" />
    </a>
  )
}

/** Numbered setup steps, folded away once the integration is connected. */
function SetupSteps({ connected, children }: { connected: boolean; children: ReactNode }) {
  return (
    <details open={!connected} className="group rounded-lg border bg-muted/30 text-sm">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 font-medium [&::-webkit-details-marker]:hidden">
        {connected ? "How to connect again" : "How to connect, step by step"}
        <ChevronDownIcon className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
      </summary>
      <ol className="grid list-decimal gap-2.5 border-t px-4 py-3 pl-9 text-muted-foreground marker:text-foreground">
        {children}
      </ol>
    </details>
  )
}

function CopyBox({ value }: { value: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="mt-2 flex items-start gap-2 rounded-md border bg-background p-2">
      <code className="min-w-0 flex-1 text-xs leading-relaxed break-all text-foreground">{value}</code>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={async () => {
          await navigator.clipboard.writeText(value)
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        }}
      >
        {copied ? <CheckIcon /> : <CopyIcon />}
        {copied ? "Copied" : "Copy"}
      </Button>
    </div>
  )
}

function integrationSections(business: SettingsData) {
  return (
    <>
      <SettingsCard
        title="Shopify"
        badge={<ConnectionBadge connected={business.shopifyConnected} />}
        description="Lets DakghorOS bring in your orders and keep them up to date in Shopify: delivery, discounts, payment and cancellations."
        action={saveShopifyAction}
        submitLabel={business.shopifyConnected ? "Save and test" : "Connect Shopify"}
        resetOnSuccess={false}
        intro={
          <SetupSteps connected={business.shopifyConnected}>
            <li>
              Go to the <ExternalLink href="https://dev.shopify.com/dashboard">Shopify Dev Dashboard</ExternalLink> and
              log in with the account that owns your store.
            </li>
            <li>
              Click <b className="text-foreground">Apps</b>, then <b className="text-foreground">Create app</b>. Name it
              &ldquo;DakghorOS&rdquo;.
            </li>
            <li>
              In the app&apos;s <b className="text-foreground">Scopes</b> box, paste this list, then click{" "}
              <b className="text-foreground">Release</b>:
              <CopyBox value={SHOPIFY_SCOPES} />
            </li>
            <li>
              Install it on your store: in your Shopify admin open <b className="text-foreground">Settings → Apps</b>,
              open DakghorOS and approve it. If Shopify asks to share customer details (name, email, phone, address),
              allow it, because DakghorOS needs them to send parcels.
            </li>
            <li>
              Back in the Dev Dashboard, open the app&apos;s <b className="text-foreground">Settings</b>. Copy the{" "}
              <b className="text-foreground">Client ID</b> and <b className="text-foreground">Client secret</b> into the
              boxes below.
            </li>
            <li>
              Your store address is the one ending in <b className="text-foreground">.myshopify.com</b> (Shopify admin →
              Settings → Domains). Then click <b className="text-foreground">Connect Shopify</b>.
            </li>
          </SetupSteps>
        }
      >
        {(s) => (
          <>
            <FormField
              id="storeDomain"
              label="Store address"
              placeholder="yourstore.myshopify.com"
              defaultValue={business.shopifyStoreDomain}
              required
              autoComplete="off"
              error={s.fieldErrors?.storeDomain}
            />
            <FormField
              id="clientId"
              label="Client ID"
              defaultValue={business.shopifyClientId}
              required
              autoComplete="off"
              error={s.fieldErrors?.clientId}
            />
            <FormField
              id="clientSecret"
              label="Client secret"
              type="password"
              autoComplete="off"
              placeholder={business.hasShopifySecret ? "Saved. Leave empty to keep it." : ""}
              required={!business.hasShopifySecret}
              error={s.fieldErrors?.clientSecret}
            />
          </>
        )}
      </SettingsCard>

      <SettingsCard
        title="Steadfast"
        badge={<ConnectionBadge connected={business.steadfastConnected} />}
        description="Lets DakghorOS book parcels, track deliveries and read your payouts. Your keys are locked (encrypted) before they're saved."
        action={saveSteadfastAction}
        submitLabel={business.steadfastConnected ? "Save and test" : "Connect Steadfast"}
        intro={
          <SetupSteps connected={business.steadfastConnected}>
            <li>
              Log in to your{" "}
              <ExternalLink href="https://steadfast.com.bd/login">Steadfast merchant account</ExternalLink>.
            </li>
            <li>
              Open the <ExternalLink href="https://steadfast.com.bd/user/api">API page</ExternalLink> (Settings → API).
              If there are no keys yet, click the button to create them.
            </li>
            <li>
              Copy the <b className="text-foreground">API Key</b> and the <b className="text-foreground">Secret Key</b>{" "}
              into the boxes below, then click <b className="text-foreground">Connect Steadfast</b>.
            </li>
          </SetupSteps>
        }
      >
        {(s) => (
          <>
            <FormField
              id="apiKey"
              label="API key"
              type="password"
              autoComplete="off"
              placeholder={business.hasSteadfastKeys ? "Saved. Leave empty to keep it." : ""}
              required={!business.hasSteadfastKeys}
              error={s.fieldErrors?.apiKey}
            />
            <FormField
              id="secretKey"
              label="Secret key"
              type="password"
              autoComplete="off"
              placeholder={business.hasSteadfastKeys ? "Saved. Leave empty to keep it." : ""}
              required={!business.hasSteadfastKeys}
              error={s.fieldErrors?.secretKey}
            />
          </>
        )}
      </SettingsCard>

      <SettingsCard
        title="Resend"
        badge={<ConnectionBadge connected={business.resendConnected} />}
        description="Sends your order emails and reports which ones arrived. The free plan allows 100 emails a day, and your replies from Gmail count too."
        action={saveResendAction}
        submitLabel={business.resendConnected ? "Save and test" : "Connect Resend"}
        intro={
          <SetupSteps connected={business.resendConnected}>
            <li>
              Open <ExternalLink href="https://resend.com/api-keys">API keys at Resend</ExternalLink> and click{" "}
              <b className="text-foreground">Create API key</b>.
            </li>
            <li>
              Name it &ldquo;DakghorOS&rdquo; and choose <b className="text-foreground">Full access</b>. With sending access
              only, DakghorOS can&apos;t see whether an email arrived.
            </li>
            <li>
              Copy the key into the box below, then click <b className="text-foreground">Connect Resend</b>. Keep the key you
              use in Gmail: this is a second one.
            </li>
          </SetupSteps>
        }
      >
        {(s) => (
          <>
            <FormField
              id="resendKey"
              label="API key"
              type="password"
              autoComplete="off"
              placeholder={business.hasResendKey ? "Saved. Leave empty to keep it." : ""}
              required={!business.hasResendKey}
              error={s.fieldErrors?.resendKey}
            />
            <FormField
              id="orderEmailFrom"
              label="Order emails come from"
              type="email"
              autoComplete="off"
              placeholder="e.g. orders@yourshop.com"
              defaultValue={business.orderEmailFrom}
              required
              hint="Its domain must be verified at Resend."
              error={s.fieldErrors?.orderEmailFrom}
            />
          </>
        )}
      </SettingsCard>

      <SettingsCard
        title="Brevo"
        badge={<ConnectionBadge connected={business.brevoConnected} />}
        description="Sends your marketing emails and reports who opened them or doesn't want them any more. The free plan allows 300 emails a day, so a bigger campaign goes out over several days."
        action={saveBrevoAction}
        submitLabel={business.brevoConnected ? "Save and test" : "Connect Brevo"}
        intro={
          <SetupSteps connected={business.brevoConnected}>
            <li>
              Open <ExternalLink href="https://app.brevo.com/settings/keys/api">API keys at Brevo</ExternalLink> and click{" "}
              <b className="text-foreground">Generate a new API key</b>. Name it &ldquo;DakghorOS&rdquo;.
            </li>
            <li>
              Copy the key into the box below, then click <b className="text-foreground">Connect Brevo</b>. Nothing is sent to
              your customers.
            </li>
          </SetupSteps>
        }
      >
        {(s) => (
          <>
            <FormField
              id="brevoKey"
              label="API key"
              type="password"
              autoComplete="off"
              placeholder={business.hasBrevoKey ? "Saved. Leave empty to keep it." : ""}
              required={!business.hasBrevoKey}
              error={s.fieldErrors?.brevoKey}
            />
            <FormField
              id="marketingEmailFrom"
              label="Marketing emails come from"
              type="email"
              autoComplete="off"
              placeholder="e.g. news@yourshop.com"
              defaultValue={business.marketingEmailFrom}
              required
              hint="It must be a verified sender at Brevo."
              error={s.fieldErrors?.marketingEmailFrom}
            />
          </>
        )}
      </SettingsCard>

      <SettingsCard
        title="Green Web"
        badge={<ConnectionBadge connected={business.greenWebConnected} />}
        description="Sends your SMS. Each one is paid from your Green Web balance, and every SMS must have Bangla text in it."
        action={saveGreenWebAction}
        submitLabel={business.greenWebConnected ? "Save and test" : "Connect Green Web"}
        intro={
          <SetupSteps connected={business.greenWebConnected}>
            <li>
              Open the <ExternalLink href="https://gwb.li/token">token page at Green Web</ExternalLink>, log in and make a
              new token.
            </li>
            <li>
              Copy it into the box below, then click <b className="text-foreground">Connect Green Web</b>. DakghorOS only
              reads your balance to test it, so no SMS is sent.
            </li>
          </SetupSteps>
        }
      >
        {(s) => (
          <FormField
            id="greenWebToken"
            label="Token"
            type="password"
            autoComplete="off"
            placeholder={business.hasGreenWebToken ? "Saved. Leave empty to keep it." : ""}
            required={!business.hasGreenWebToken}
            error={s.fieldErrors?.greenWebToken}
          />
        )}
      </SettingsCard>
    </>
  )
}
