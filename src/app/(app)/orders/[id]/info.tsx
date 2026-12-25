export function Info({ label, value, className }: { label: string; value: React.ReactNode; className?: string }) {
  return (
    <div className={className}>
      <p className="text-xs text-muted-foreground">{label}</p>
      <div className="mt-0.5 break-words">{value || <span className="text-muted-foreground">-</span>}</div>
    </div>
  )
}
