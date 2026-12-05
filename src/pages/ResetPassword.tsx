import { useState, type FormEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../auth'
import { supabase } from '../lib/supabase'
import { friendlyError } from '../lib/format'

export default function ResetPassword() {
  const { session, loading } = useAuth()
  const navigate = useNavigate()
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.auth.updateUser({ password })
    if (error) setError(friendlyError(error))
    else navigate('/', { replace: true })
  }

  if (loading) return <p className="center muted">Loading…</p>
  if (!session) {
    return (
      <main className="auth-page">
        <p className="card">This reset link has expired. Please request a new one.</p>
      </main>
    )
  }

  return (
    <main className="auth-page">
      <h1>Choose a new password</h1>
      <form onSubmit={submit} className="card stack">
        <label>
          New password
          <input type="password" minLength={8} required autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p className="error">{error}</p>}
        <button className="primary">Save password</button>
      </form>
    </main>
  )
}
