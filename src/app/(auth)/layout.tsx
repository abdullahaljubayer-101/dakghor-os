export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-zinc-50/60 px-4 py-10">
      <div className="mb-8 flex items-center gap-2">
        <span className="grid size-8 place-items-center rounded-md bg-foreground text-sm font-semibold text-background">
          D
        </span>
        <span className="text-lg font-semibold tracking-tight">DakghorOS</span>
      </div>
      <div className="w-full max-w-sm">{children}</div>
    </div>
  )
}
