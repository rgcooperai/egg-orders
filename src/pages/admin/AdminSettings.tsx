import { useEffect, useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { friendlyError } from '../../lib/format'
import type { Settings } from '../../lib/types'

export default function AdminSettings() {
  const [s, setS] = useState<Settings | null>(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.from('settings').select('*').eq('id', 1).single().then(({ data }) => setS(data as Settings))
  }, [])

  if (!s) return <p className="muted">Loading…</p>

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!s) return
    setMessage('')
    setError('')
    const { error } = await supabase
      .from('settings')
      .update({
        price_per_dozen: s.price_per_dozen,
        cutoff_time: s.cutoff_time,
        max_per_order: s.max_per_order,
        reminders_enabled: s.reminders_enabled,
      })
      .eq('id', 1)
    if (error) return setError(friendlyError(error))
    // The new price also applies to the week that is open now.
    await supabase.from('weeks').update({ price_per_dozen: s.price_per_dozen }).eq('status', 'open').gt('cutoff_at', new Date().toISOString())
    setMessage('Saved. A new cutoff time applies from next week.')
  }

  return (
    <section className="stack">
      <h1>Settings</h1>
      <form onSubmit={submit} className="card stack">
        <label>
          Price per dozen ($)
          <input
            type="number"
            min="0"
            step="0.25"
            value={s.price_per_dozen}
            onChange={(e) => setS({ ...s, price_per_dozen: Number(e.target.value) })}
          />
          <span className="small muted">Shown to residents and on the pickup list. Use 0 to hide prices.</span>
        </label>
        <label>
          Saturday cutoff time
          <input type="time" value={s.cutoff_time.slice(0, 5)} onChange={(e) => setS({ ...s, cutoff_time: e.target.value })} />
        </label>
        <label>
          Most dozens one household can order
          <input
            type="number"
            min="1"
            max="50"
            value={s.max_per_order}
            onChange={(e) => setS({ ...s, max_per_order: Number(e.target.value) })}
          />
        </label>
        <label className="check">
          <input type="checkbox" checked={s.reminders_enabled} onChange={(e) => setS({ ...s, reminders_enabled: e.target.checked })} />
          Send a Friday evening reminder to residents who haven't ordered
        </label>
        {message && <p className="success">{message}</p>}
        {error && <p className="error">{error}</p>}
        <button className="primary">Save settings</button>
      </form>
    </section>
  )
}
