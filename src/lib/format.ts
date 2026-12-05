import type { Week } from './types'

export const TIMEZONE = 'America/Toronto'

/** "Saturday, December 12" for a date-only string like 2026-12-12. */
export function formatDay(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-CA', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  })
}

/** "Sat, Dec 12, 12:00 PM" for a timestamp, in the building's time zone. */
export function formatDateTime(iso: string, timeZone = TIMEZONE): string {
  return new Date(iso).toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone,
  })
}

export function formatMoney(amount: number): string {
  return amount.toLocaleString('en-CA', { style: 'currency', currency: 'CAD' })
}

export function dozens(n: number): string {
  return `${n} dozen`
}

export function acceptsOrders(week: Week, now = new Date()): boolean {
  return week.status === 'open' && now < new Date(week.cutoff_at)
}

/** Turns Supabase/Postgres errors into something a resident can act on. */
export function friendlyError(err: unknown): string {
  const msg = err instanceof Error ? err.message : typeof err === 'object' && err && 'message' in err ? String((err as { message: unknown }).message) : String(err)
  if (/Database error saving new user|Invalid invitation code/i.test(msg)) {
    return 'That invitation code did not work. Check it with the egg organizer.'
  }
  if (/Invalid login credentials/i.test(msg)) return 'Email or password is incorrect.'
  if (/Email not confirmed/i.test(msg)) return 'Please confirm your email first. Check your inbox for the link.'
  return msg
}
