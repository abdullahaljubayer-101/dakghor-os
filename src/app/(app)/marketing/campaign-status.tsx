import { CAMPAIGN_STATUS } from "@/lib/marketing/content"
import { cn } from "@/lib/utils"

export function CampaignStatus({ status }: { status: string }) {
  const { label, style } = CAMPAIGN_STATUS[status] ?? CAMPAIGN_STATUS.draft
  return <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ring-1 ring-inset", style)}>{label}</span>
}
