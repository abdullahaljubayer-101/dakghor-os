import { requireBusiness } from "@/lib/dal"
import { openBackup } from "@/lib/jobs/backup"

/** Downloads one backup file (signed-in owner only). */
export async function GET(_request: Request, { params }: RouteContext<"/settings/backups/[file]">) {
  await requireBusiness()
  const { file } = await params
  const stream = await openBackup(file)
  if (!stream) return new Response("This backup no longer exists.", { status: 404 })
  return new Response(stream, {
    headers: {
      "Content-Type": "application/gzip",
      "Content-Disposition": `attachment; filename="${file}"`,
      "Cache-Control": "private, no-store",
    },
  })
}
