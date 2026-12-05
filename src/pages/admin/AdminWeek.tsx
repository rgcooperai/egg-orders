import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { useCurrentWeek } from '../../lib/useWeek'
import { acceptsOrders, formatDateTime, formatDay, formatMoney, friendlyError } from '../../lib/format'
import type { Profile, Week } from '../../lib/types'

interface OrderRow {
  id: number
  quantity: number
  picked_up: boolean
  resident_id: string | null
  profiles: Pick<Profile, 'full_name' | 'unit' | 'phone'> | null
}

export default function AdminWeek() {
  const { week, settings, error: weekError, loading, setWeek } = useCurrentWeek()
  const [orders, setOrders] = useState<OrderRow[]>([])
  const [residents, setResidents] = useState<Profile[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  const loadOrders = useCallback(async (w: Week) => {
    const [o, r] = await Promise.all([
      supabase
        .from('orders')
        .select('id, quantity, picked_up, resident_id, profiles(full_name, unit, phone)')
        .eq('week_id', w.id),
      supabase.from('profiles').select('*').eq('active', true),
    ])
    if (o.error) setError(o.error.message)
    setOrders(((o.data ?? []) as unknown as OrderRow[]).filter((x) => x.quantity > 0))
    setResidents((r.data ?? []) as Profile[])
  }, [])

  useEffect(() => {
    if (week) void loadOrders(week)
  }, [week, loadOrders])

  if (loading) return <p className="muted">Loading…</p>
  if (weekError || !week || !settings) return <p className="error">{weekError || 'Could not load this week.'}</p>

  const open = acceptsOrders(week)
  const price = Number(week.price_per_dozen)
  const total = orders.reduce((sum, o) => sum + o.quantity, 0)
  const sorted = [...orders].sort((a, b) =>
    (a.profiles?.unit ?? '').localeCompare(b.profiles?.unit ?? '', undefined, { numeric: true }),
  )
  const orderedIds = new Set(orders.map((o) => o.resident_id))
  const notOrdered = residents.filter((r) => !orderedIds.has(r.id))
  const pickedUp = orders.filter((o) => o.picked_up).length

  async function togglePickedUp(o: OrderRow) {
    setOrders(orders.map((x) => (x.id === o.id ? { ...x, picked_up: !x.picked_up } : x)))
    const { error } = await supabase.from('orders').update({ picked_up: !o.picked_up }).eq('id', o.id)
    if (error) {
      setError(friendlyError(error))
      setOrders(orders)
    }
  }

  async function markDelivered() {
    if (!week || !confirm('Tell everyone who ordered that the eggs are here?')) return
    setBusy(true)
    const { data, error } = await supabase.rpc('mark_delivered', { p_week_id: week.id })
    if (error) {
      setBusy(false)
      setError(friendlyError(error))
      return
    }
    setWeek(data as Week)
    // Email residents now; if this fails, the 15-minute scheduled run sends it.
    const sent = await supabase.functions.invoke('notify', { body: {} })
    setBusy(false)
    setNotice(
      sent.error
        ? 'Marked delivered. The email to residents will go out within 15 minutes.'
        : 'Marked delivered and emailed everyone who ordered.',
    )
  }

  async function setStatus(status: Week['status']) {
    if (!week) return
    const { data, error } = await supabase.from('weeks').update({ status }).eq('id', week.id).select().single()
    if (error) setError(friendlyError(error))
    else setWeek(data as Week)
  }

  return (
    <section className="stack">
      <div className="no-print">
        <p className="eyebrow">Delivery {formatDay(week.delivery_date)}</p>
        <h1>{total} dozen ordered</h1>
        <p className="muted">
          {orders.length} of {residents.length} households ordered.{' '}
          {week.status === 'skipped'
            ? 'This week is skipped.'
            : open
              ? `Orders close ${formatDateTime(week.cutoff_at, settings.timezone)}.`
              : week.status === 'delivered'
                ? `Delivered ${formatDateTime(week.delivered_at!, settings.timezone)}. ${pickedUp} of ${orders.length} picked up.`
                : 'Ordering is closed. Place the order with your supplier.'}
        </p>
      </div>

      {error && <p className="error">{error}</p>}
      {notice && <p className="success no-print">{notice}</p>}

      <div className="actions no-print">
        {week.status === 'open' && !open && (
          <button className="primary" onClick={markDelivered} disabled={busy}>
            Eggs are here
          </button>
        )}
        <button onClick={() => window.print()} disabled={orders.length === 0}>Print pickup list</button>
        {week.status === 'open' && open && orders.length === 0 && (
          <button onClick={() => setStatus('skipped')}>Skip this week</button>
        )}
        {week.status === 'skipped' && <button onClick={() => setStatus('open')}>Reopen this week</button>}
      </div>

      <div className="card">
        <h2 className="print-only">
          Egg pickup, {formatDay(week.delivery_date)}: {total} dozen
        </h2>
        {sorted.length === 0 ? (
          <p className="muted">No orders yet.</p>
        ) : (
          <table className="pickup">
            <thead>
              <tr>
                <th>Unit</th>
                <th>Name</th>
                <th className="num">Dozen</th>
                {price > 0 && <th className="num">Owes</th>}
                <th className="num">Picked up</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((o) => (
                <tr key={o.id} className={o.picked_up ? 'done' : ''}>
                  <td>{o.profiles?.unit ?? '—'}</td>
                  <td>
                    {o.profiles?.full_name ?? 'Former resident'}
                    {o.profiles?.phone && <div className="small muted no-print">{o.profiles.phone}</div>}
                  </td>
                  <td className="num">{o.quantity}</td>
                  {price > 0 && <td className="num">{formatMoney(price * o.quantity)}</td>}
                  <td className="num">
                    <input
                      type="checkbox"
                      aria-label={`Picked up by unit ${o.profiles?.unit ?? ''}`}
                      checked={o.picked_up}
                      onChange={() => togglePickedUp(o)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={2}>Total</td>
                <td className="num">{total}</td>
                {price > 0 && <td className="num">{formatMoney(price * total)}</td>}
                <td />
              </tr>
            </tfoot>
          </table>
        )}
      </div>

      {open && notOrdered.length > 0 && (
        <div className="card no-print">
          <h2>Not ordered yet</h2>
          <ul className="plain">
            {notOrdered.map((r) => (
              <li key={r.id}>
                Unit {r.unit}: {r.full_name}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
