import { useEffect, useState } from 'react'
import { useAuth } from '../../auth'
import { supabase } from '../../lib/supabase'
import { friendlyError } from '../../lib/format'
import type { Profile } from '../../lib/types'

export default function AdminResidents() {
  const { profile: me } = useAuth()
  const [residents, setResidents] = useState<Profile[]>([])
  const [code, setCode] = useState('')
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    const [r, c] = await Promise.all([
      supabase.from('profiles').select('*'),
      supabase.from('invite_codes').select('code').eq('id', 1).single(),
    ])
    if (r.error) setError(r.error.message)
    setResidents(
      ((r.data ?? []) as Profile[]).sort((a, b) => a.unit.localeCompare(b.unit, undefined, { numeric: true })),
    )
    if (c.data) setCode(c.data.code)
  }

  useEffect(() => {
    void load()
  }, [])

  const link = `${window.location.origin}/signup?code=${code}`

  async function copy() {
    await navigator.clipboard.writeText(link)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  async function regenerate() {
    if (!confirm('Make a new invitation code? The old link will stop working for new sign-ups.')) return
    const { data, error } = await supabase.rpc('regenerate_invite_code')
    if (error) setError(friendlyError(error))
    else setCode(data as string)
  }

  async function update(r: Profile, patch: Partial<Profile>) {
    const { error } = await supabase.from('profiles').update(patch).eq('id', r.id)
    if (error) setError(friendlyError(error))
    else setResidents(residents.map((x) => (x.id === r.id ? { ...x, ...patch } : x)))
  }

  const active = residents.filter((r) => r.active)
  const paused = residents.filter((r) => !r.active)

  return (
    <section className="stack">
      <h1>Residents</h1>
      {error && <p className="error">{error}</p>}

      <div className="card stack">
        <h2>Invite a resident</h2>
        <p className="small muted">Send this link to a new resident. It fills in the invitation code for them.</p>
        <code className="link">{link}</code>
        <div className="actions">
          <button className="primary" onClick={copy}>{copied ? 'Copied!' : 'Copy link'}</button>
          <button onClick={regenerate}>New code</button>
        </div>
      </div>

      <div className="card">
        <h2>{active.length} active</h2>
        <ul className="residents">
          {active.map((r) => (
            <li key={r.id}>
              <div>
                <strong>Unit {r.unit}</strong> · {r.full_name}
                {r.role === 'admin' && <span className="badge">admin</span>}
                <div className="small muted">
                  <a href={`tel:${r.phone}`}>{r.phone}</a> · <a href={`mailto:${r.email}`}>{r.email}</a>
                </div>
              </div>
              {r.id !== me?.id && (
                <div className="actions">
                  <button className="small" onClick={() => update(r, { role: r.role === 'admin' ? 'resident' : 'admin' })}>
                    {r.role === 'admin' ? 'Remove admin' : 'Make admin'}
                  </button>
                  <button className="small" onClick={() => confirm(`Pause ${r.full_name}? They will not be able to order.`) && update(r, { active: false })}>
                    Pause
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>

      {paused.length > 0 && (
        <div className="card">
          <h2>Paused</h2>
          <ul className="residents">
            {paused.map((r) => (
              <li key={r.id}>
                <div>
                  <strong>Unit {r.unit}</strong> · {r.full_name}
                </div>
                <button className="small" onClick={() => update(r, { active: true })}>Reactivate</button>
              </li>
            ))}
          </ul>
          <p className="small muted">To delete someone's account and details for good, remove them under Authentication in Supabase.</p>
        </div>
      )}
    </section>
  )
}
