import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { friendlyError } from '../lib/format'

export default function Signup() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [form, setForm] = useState({
    full_name: '',
    unit: '',
    phone: '',
    email: '',
    password: '',
    invite_code: params.get('code') ?? '',
  })
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm({ ...form, [k]: e.target.value })

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const { data, error } = await supabase.auth.signUp({
      email: form.email.trim(),
      password: form.password,
      options: {
        emailRedirectTo: window.location.origin,
        data: {
          full_name: form.full_name.trim(),
          unit: form.unit.trim(),
          phone: form.phone.trim(),
          invite_code: form.invite_code.trim(),
        },
      },
    })
    setBusy(false)
    if (error) {
      setError(friendlyError(error))
    } else if (data.session) {
      navigate('/', { replace: true })
    } else {
      setDone(true)
    }
  }

  if (done) {
    return (
      <main className="auth-page">
        <h1>Check your email</h1>
        <p className="card">
          We sent a confirmation link to <strong>{form.email}</strong>. Open it on this phone to finish signing up.
        </p>
      </main>
    )
  }

  return (
    <main className="auth-page">
      <h1>Join Egg Orders</h1>
      <form onSubmit={submit} className="card stack">
        <label>
          Full name
          <input required autoComplete="name" value={form.full_name} onChange={set('full_name')} />
        </label>
        <label>
          Unit number
          <input required value={form.unit} onChange={set('unit')} />
        </label>
        <label>
          Phone number
          <input required type="tel" autoComplete="tel" value={form.phone} onChange={set('phone')} />
        </label>
        <label>
          Email
          <input required type="email" autoComplete="email" value={form.email} onChange={set('email')} />
        </label>
        <label>
          Password
          <input required type="password" minLength={8} autoComplete="new-password" value={form.password} onChange={set('password')} />
          <span className="small muted">At least 8 characters.</span>
        </label>
        <label>
          Invitation code
          <input required value={form.invite_code} onChange={set('invite_code')} />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy}>{busy ? 'Creating account…' : 'Create account'}</button>
        <p className="small">
          Already have an account? <Link to="/login">Sign in</Link>
        </p>
      </form>
    </main>
  )
}
