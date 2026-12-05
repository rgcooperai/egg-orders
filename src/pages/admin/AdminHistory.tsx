import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { formatDay } from '../../lib/format'
import type { Week } from '../../lib/types'

type WeekWithOrders = Week & { orders: { quantity: number }[] }

export default function AdminHistory() {
  const [weeks, setWeeks] = useState<WeekWithOrders[] | null>(null)

  useEffect(() => {
    supabase
      .from('weeks')
      .select('*, orders(quantity)')
      .order('delivery_date', { ascending: false })
      .limit(52)
      .then(({ data }) => setWeeks((data ?? []) as WeekWithOrders[]))
  }, [])

  if (!weeks) return <p className="muted">Loading…</p>

  return (
    <section className="stack">
      <h1>History</h1>
      <div className="card">
        {weeks.length === 0 ? (
          <p className="muted">No weeks yet.</p>
        ) : (
          <table className="pickup">
            <thead>
              <tr>
                <th>Delivery</th>
                <th className="num">Households</th>
                <th className="num">Dozen</th>
              </tr>
            </thead>
            <tbody>
              {weeks.map((w) => {
                const placed = w.orders.filter((o) => o.quantity > 0)
                return (
                  <tr key={w.id}>
                    <td>
                      {formatDay(w.delivery_date)}
                      {w.status === 'skipped' && <span className="badge">skipped</span>}
                    </td>
                    <td className="num">{placed.length}</td>
                    <td className="num">{placed.reduce((s, o) => s + o.quantity, 0)}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}
