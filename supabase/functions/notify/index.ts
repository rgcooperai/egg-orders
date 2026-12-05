// Sends the weekly egg emails that are due. Called every 15 minutes by a
// scheduled job (with the CRON_SECRET header) and by the admin's app right
// after "Eggs are here" (with her sign-in token). Safe to call any time:
// each email goes out once per week.
//
// Environment (Supabase > Edge Functions > Secrets):
//   RESEND_API_KEY  from resend.com; leave unset to log emails instead of sending
//   EMAIL_FROM      e.g. "Egg Orders <eggs@yourdomain.ca>"
//   APP_URL         e.g. "https://eggs.yourdomain.ca"
//   CRON_SECRET     any long random string, also stored in the database vault
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.

type Kind = 'open' | 'reminder' | 'closed' | 'delivered'

interface Week {
  id: number
  delivery_date: string
  cutoff_at: string
  price_per_dozen: number
}
interface Recipient {
  email: string
  full_name: string
  unit: string
  quantity: number | null
}
interface Email {
  from: string
  to: string[]
  subject: string
  text: string
  html: string
  reply_to?: string
}

const env = (k: string) => Deno.env.get(k) ?? ''
const SUPABASE_URL = env('SUPABASE_URL')
const SERVICE_KEY = env('SUPABASE_SERVICE_ROLE_KEY')
const RESEND_API_KEY = env('RESEND_API_KEY')
const EMAIL_FROM = env('EMAIL_FROM') || 'Egg Orders <onboarding@resend.dev>'
const APP_URL = env('APP_URL').replace(/\/$/, '')
const CRON_SECRET = env('CRON_SECRET')

// Minimal database client: the function only needs a few REST calls, so it
// has no package dependencies.
const dbHeaders = { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' }

async function rest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...init, headers: { ...dbHeaders, ...init.headers } })
  if (!res.ok) throw new Error(`Database ${res.status}: ${await res.text()}`)
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}
const rpc = <T>(fn: string, args: Record<string, unknown> = {}) =>
  rest<T>(`rpc/${fn}`, { method: 'POST', body: JSON.stringify(args) })
const select = <T>(table: string, query: string) => rest<T>(`${table}?${query}`)

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
}

/** True for the scheduler (shared secret) or a signed-in, active admin. */
async function authorized(req: Request): Promise<boolean> {
  if (CRON_SECRET && req.headers.get('x-cron-secret') === CRON_SECRET) return true
  const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '')
  if (!token) return false
  const res = await fetch(`${SUPABASE_URL}/auth/v1/user`, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${token}` },
  })
  if (!res.ok) return false
  const user = (await res.json()) as { id?: string }
  if (!user.id) return false
  const rows = await select<{ role: string; active: boolean }[]>('profiles', `select=role,active&id=eq.${encodeURIComponent(user.id)}`)
  return rows[0]?.role === 'admin' && rows[0].active === true
}

// ---------------------------------------------------------------------------
// Wording
// ---------------------------------------------------------------------------

function fmtDay(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', {
    weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC',
  })
}
function fmtTime(iso: string, tz: string): string {
  return new Date(iso).toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZone: tz })
}
const money = (n: number) => n.toLocaleString('en-CA', { style: 'currency', currency: 'CAD' })
const first = (name: string) => name.trim().split(/\s+/)[0] || 'there'
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

function html(paragraphs: string[], button?: { label: string; url: string }): string {
  const body = paragraphs.map((p) => `<p style="margin:0 0 14px">${p}</p>`).join('')
  const btn = button
    ? `<p style="margin:20px 0"><a href="${button.url}" style="background:#c98a1b;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600">${esc(button.label)}</a></p>`
    : ''
  return `<div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:16px;line-height:1.5;color:#2b2620;max-width:520px">${body}${btn}<p style="margin:24px 0 0;font-size:13px;color:#7a7166">Egg Orders · <a href="${APP_URL}/profile" style="color:#7a7166">Email settings</a></p></div>`
}

async function buildEmails(kind: Kind, week: Week, people: Recipient[], tz: string): Promise<Email[]> {
  const day = fmtDay(week.delivery_date)
  const cutoff = fmtTime(week.cutoff_at, tz)
  const price = Number(week.price_per_dozen)
  const link = APP_URL || ''

  if (kind === 'open') {
    return people.map((p) => ({
      from: EMAIL_FROM,
      to: [p.email],
      subject: `Egg orders are open for ${day}`,
      text: `Hi ${first(p.full_name)},\n\nOrdering is open for this week's egg delivery on ${day}. Place your order by ${cutoff}:\n${link}\n`,
      html: html(
        [`Hi ${esc(first(p.full_name))},`, `Ordering is open for this week's egg delivery on <strong>${day}</strong>. Place your order by <strong>${cutoff}</strong>.`],
        { label: 'Order eggs', url: link },
      ),
    }))
  }

  if (kind === 'reminder') {
    return people.map((p) => ({
      from: EMAIL_FROM,
      to: [p.email],
      subject: `Reminder: egg orders close ${cutoff}`,
      text: `Hi ${first(p.full_name)},\n\nYou haven't ordered eggs for ${day} yet. Orders close ${cutoff}:\n${link}\n\nNot this week? No need to do anything.\n`,
      html: html(
        [`Hi ${esc(first(p.full_name))},`, `You haven't ordered eggs for ${day} yet. Orders close <strong>${cutoff}</strong>.`, 'Not this week? No need to do anything.'],
        { label: 'Order eggs', url: link },
      ),
    }))
  }

  if (kind === 'delivered') {
    return people.map((p) => {
      const qty = p.quantity ?? 0
      const owes = price > 0 ? ` Please leave ${money(price * qty)} in the jar.` : ' Please leave cash in the jar.'
      return {
        from: EMAIL_FROM,
        to: [p.email],
        subject: 'Your eggs are here!',
        text: `Hi ${first(p.full_name)},\n\nYour ${qty} dozen eggs are ready for pickup at the organizer's door.${owes}\n`,
        html: html([`Hi ${esc(first(p.full_name))},`, `Your <strong>${qty} dozen</strong> eggs are ready for pickup at the organizer's door.${owes}`]),
      }
    })
  }

  // closed: the admin gets the total and the pickup list.
  const rows = await select<unknown[]>('orders', `select=quantity,profiles(full_name,unit)&week_id=eq.${week.id}&quantity=gt.0`)
  const orders = ((rows ?? []) as { quantity: number; profiles: { full_name: string; unit: string } | null }[])
    .sort((a, b) => (a.profiles?.unit ?? '').localeCompare(b.profiles?.unit ?? '', undefined, { numeric: true }))
  const total = orders.reduce((s, o) => s + o.quantity, 0)
  const lines = orders.map((o) => `Unit ${o.profiles?.unit ?? '?'}  ${o.profiles?.full_name ?? 'Former resident'}: ${o.quantity}`)
  const tableRows = orders
    .map((o) => `<tr><td style="padding:4px 12px 4px 0">${esc(o.profiles?.unit ?? '?')}</td><td style="padding:4px 12px 4px 0">${esc(o.profiles?.full_name ?? 'Former resident')}</td><td style="padding:4px 0;text-align:right">${o.quantity}</td></tr>`)
    .join('')
  const table = orders.length
    ? `<table style="border-collapse:collapse;font-size:15px"><tr style="color:#7a7166;font-size:13px"><td>Unit</td><td>Name</td><td style="text-align:right">Dozen</td></tr>${tableRows}</table>`
    : 'Nobody ordered this week.'

  return people.map((p) => ({
    from: EMAIL_FROM,
    to: [p.email],
    subject: `Egg orders closed: ${total} dozen for ${day}`,
    text: `Hi ${first(p.full_name)},\n\nOrders for ${day} are closed. Total: ${total} dozen from ${orders.length} households.\n\n${lines.join('\n')}\n\nPickup list: ${link}/admin\n`,
    html: html(
      [`Hi ${esc(first(p.full_name))},`, `Orders for ${day} are closed. Total: <strong>${total} dozen</strong> from ${orders.length} households.`, table],
      { label: 'Open pickup list', url: `${link}/admin` },
    ),
  }))
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

async function send(emails: Email[]): Promise<void> {
  if (!RESEND_API_KEY) {
    for (const e of emails) console.log(`[dry run] to ${e.to.join(', ')}: ${e.subject}\n${e.text}`)
    return
  }
  for (let i = 0; i < emails.length; i += 100) {
    const res = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(emails.slice(i, i + 100)),
    })
    if (!res.ok) throw new Error(`Resend ${res.status}: ${await res.text()}`)
  }
}

async function run() {
  const [settings] = await select<{ timezone: string }[]>('settings', 'select=timezone&id=eq.1')
  const due = await rpc<{ week_id: number; kind: Kind }[]>('due_notifications')

  const results: { kind: Kind; sent?: number; skipped?: string; error?: string }[] = []
  for (const { week_id, kind } of due ?? []) {
    const claimed = await rpc<boolean>('claim_notification', { p_week_id: week_id, p_kind: kind })
    if (!claimed) {
      results.push({ kind, skipped: 'already sent' })
      continue
    }
    try {
      const [week] = await select<Week[]>('weeks', `select=*&id=eq.${week_id}`)
      const people = await rpc<Recipient[]>('notification_recipients', { p_week_id: week_id, p_kind: kind })
      const emails = await buildEmails(kind, week, people ?? [], settings.timezone)
      await send(emails)
      await rpc('finish_notification', { p_week_id: week_id, p_kind: kind, p_recipients: emails.length })
      results.push({ kind, sent: emails.length })
    } catch (e) {
      // Release the claim so the next run tries again.
      await rpc('finish_notification', { p_week_id: week_id, p_kind: kind, p_recipients: null }).catch(() => {})
      results.push({ kind, error: e instanceof Error ? e.message : String(e) })
    }
  }
  return { dryRun: !RESEND_API_KEY, results }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (!(await authorized(req))) return json({ error: 'Not allowed' }, 401)
  try {
    return json(await run())
  } catch (e) {
    console.error(e)
    return json({ error: e instanceof Error ? e.message : String(e) }, 500)
  }
})
