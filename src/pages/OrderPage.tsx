import { useEffect, useState } from 'react'
import { useAuth } from '../auth'
import { supabase } from '../lib/supabase'
import { useCurrentWeek } from '../lib/useWeek'
import { acceptsOrders, dozens, formatDateTime, formatDay, formatMoney, friendlyError } from '../lib/format'
import type { Order } from '../lib/types'

export default function OrderPage() {
  const { profile } = useAuth()
  const { week, settings, error: weekError, loading } = useCurrentWeek()
  const [order, setOrder] = useState<Order | null>(null)
  const [quantity, setQuantity] = useState(0)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    if (!week || !profile) return
    supabase
      .from('orders')
      .select('*')
      .eq('week_id', week.id)
      .eq('resident_id', profile.id)
      .maybeSingle()
      .then(({ data }) => {
        setOrder(data as Order | null)
        setQuantity((data as Order | null)?.quantity ?? 0)
      })
  }, [week, profile])

  if (loading) return <p className="muted">Loading…</p>
  if (weekError || !week || !settings) return <p className="error">{weekError || 'Could not load this week.'}</p>

  const open = acceptsOrders(week)
  const price = Number(week.price_per_dozen)
  const changed = quantity !== (order?.quantity ?? 0) || !order

  async function save() {
    if (!week) return
    setSaving(true)
    setError('')
    setMessage('')
    const { data, error } = await supabase.rpc('place_order', { p_week_id: week.id, p_quantity: quantity })
    setSaving(false)
    if (error) {
      setError(friendlyError(error))
    } else {
      setOrder(data as Order)
      setMessage(quantity === 0 ? 'Saved: no eggs for you this week.' : `Saved: ${dozens(quantity)}.`)
    }
  }

  return (
    <section className="stack">
      <h1>Hi {profile?.full_name.split(' ')[0]}</h1>

      <div className="card stack">
        <p className="eyebrow">Delivery {formatDay(week.delivery_date)}</p>

        {week.status === 'skipped' && <p>No egg delivery this week. See you next week!</p>}

        {open && (
          <>
            <p>
              Orders close <strong>{formatDateTime(week.cutoff_at, settings.timezone)}</strong>. You can change your order
              until then.
            </p>
            <div className="stepper" role="group" aria-label="Dozens of eggs">
              <button type="button" onClick={() => setQuantity(Math.max(0, quantity - 1))} disabled={quantity <= 0} aria-label="One fewer dozen">−</button>
              <span className="qty">
                <strong>{quantity}</strong>
                <span className="small muted">dozen</span>
              </span>
              <button type="button" onClick={() => setQuantity(Math.min(settings.max_per_order, quantity + 1))} disabled={quantity >= settings.max_per_order} aria-label="One more dozen">+</button>
            </div>
            {price > 0 && quantity > 0 && (
              <p className="small muted">{formatMoney(price * quantity)} cash at pickup ({formatMoney(price)} per dozen)</p>
            )}
            <button className="primary" onClick={save} disabled={saving || !changed}>
              {saving ? 'Saving…' : order ? 'Update my order' : 'Place my order'}
            </button>
            {message && <p className="success">{message}</p>}
            {error && <p className="error">{error}</p>}
          </>
        )}

        {!open && week.status !== 'skipped' && (
          <>
            {order && order.quantity > 0 ? (
              <p>
                You ordered <strong>{dozens(order.quantity)}</strong>
                {price > 0 && <> ({formatMoney(price * order.quantity)} cash at pickup)</>}.
              </p>
            ) : (
              <p>Ordering is closed for this week, and you did not order. A new week opens on Sunday.</p>
            )}
            {order && order.quantity > 0 && week.status === 'open' && (
              <p className="muted">Ordering is closed. You will get an email when the eggs arrive.</p>
            )}
            {order && order.quantity > 0 && week.status === 'delivered' && !order.picked_up && (
              <p className="success">Your eggs are here! Pick them up at the organizer's door and leave cash in the jar.</p>
            )}
            {order?.picked_up && <p className="success">Picked up. Thank you!</p>}
          </>
        )}
      </div>
    </section>
  )
}
