import { useState, type FormEvent } from 'react'
import { useAuth } from '../auth'
import { supabase } from '../lib/supabase'
import { friendlyError } from '../lib/format'

export default function ProfilePage() {
  const { profile, refreshProfile, signOut } = useAuth()
  const [form, setForm] = useState({
    full_name: profile?.full_name ?? '',
    unit: profile?.unit ?? '',
    phone: profile?.phone ?? '',
    reminders: profile?.reminders ?? true,
  })
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  if (!profile) return null

  async function submit(e: FormEvent) {
    e.preventDefault()
    setMessage('')
    setError('')
    const { error } = await supabase
      .from('profiles')
      .update({
        full_name: form.full_name.trim(),
        unit: form.unit.trim(),
        phone: form.phone.trim(),
        reminders: form.reminders,
      })
      .eq('id', profile!.id)
    if (error) setError(friendlyError(error))
    else {
      setMessage('Saved.')
      await refreshProfile()
    }
  }

  return (
    <section className="stack">
      <h1>Your details</h1>
      <form onSubmit={submit} className="card stack">
        <label>
          Full name
          <input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
        </label>
        <label>
          Unit number
          <input required value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} />
        </label>
        <label>
          Phone number
          <input required type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
        </label>
        <label>
          Email
          <input value={profile.email} disabled />
        </label>
        <label className="check">
          <input type="checkbox" checked={form.reminders} onChange={(e) => setForm({ ...form, reminders: e.target.checked })} />
          Send me a reminder if I haven't ordered by Friday evening
        </label>
        {message && <p className="success">{message}</p>}
        {error && <p className="error">{error}</p>}
        <button className="primary">Save</button>
      </form>
      <button onClick={signOut}>Sign out</button>
    </section>
  )
}
