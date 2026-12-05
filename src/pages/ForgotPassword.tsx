import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { friendlyError } from '../lib/format'

export default function ForgotPassword() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: FormEvent) {
    e.preventDefault()
    setError('')
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    })
    if (error) setError(friendlyError(error))
    else setSent(true)
  }

  return (
    <main className="auth-page">
      <h1>Reset password</h1>
      {sent ? (
        <p className="card">If that email has an account, a reset link is on its way.</p>
      ) : (
        <form onSubmit={submit} className="card stack">
          <label>
            Email
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          </label>
          {error && <p className="error">{error}</p>}
          <button className="primary">Send reset link</button>
        </form>
      )}
      <p className="small center"><Link to="/login">Back to sign in</Link></p>
    </main>
  )
}
