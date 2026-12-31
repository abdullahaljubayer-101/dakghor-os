/** The providers nearly every customer uses. Anything one slip away from these is almost surely a typo. */
const COMMON = ["gmail.com", "yahoo.com", "hotmail.com", "outlook.com", "icloud.com", "live.com"]
/** Real providers that only look like a typo of one above. */
const REAL = [...COMMON, "mail.com", "ymail.com", "email.com", "me.com"]

/** True when one letter was added, left out, changed or swapped with its neighbour. */
function oneSlip(a: string, b: string): boolean {
  if (a === b || Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && a[i] === b[i]) i++
  const restA = a.slice(i)
  const restB = b.slice(i)
  return (
    restA.slice(1) === restB || // added
    restA === restB.slice(1) || // left out
    restA.slice(1) === restB.slice(1) || // changed
    (restA.length > 1 && restA[0] === restB[1] && restA[1] === restB[0] && restA.slice(2) === restB.slice(2)) // swapped
  )
}

/** The address the customer probably meant, or null when it looks fine. */
export function suggestEmail(email: string | null | undefined): string | null {
  const [user, domain, ...more] = (email ?? "").trim().toLowerCase().split("@")
  if (!user || !domain || more.length || REAL.includes(domain)) return null
  // Gmail and iCloud have no other endings, so gmail.con, gmail.co and gmail.com.bd are all wrong.
  const fixed = /^gmail\b/.test(domain) ? "gmail.com" : /^icloud\b/.test(domain) ? "icloud.com" : COMMON.find((c) => oneSlip(domain, c))
  return fixed ? `${user}@${fixed}` : null
}
