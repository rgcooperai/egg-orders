import type { ReactNode } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthProvider, useAuth } from './auth'
import { isConfigured } from './lib/supabase'
import Layout from './components/Layout'
import Login from './pages/Login'
import Signup from './pages/Signup'
import ForgotPassword from './pages/ForgotPassword'
import ResetPassword from './pages/ResetPassword'
import OrderPage from './pages/OrderPage'
import ProfilePage from './pages/ProfilePage'
import AdminWeek from './pages/admin/AdminWeek'
import AdminResidents from './pages/admin/AdminResidents'
import AdminSettings from './pages/admin/AdminSettings'
import AdminHistory from './pages/admin/AdminHistory'

function RequireAuth({ children, admin = false }: { children: ReactNode; admin?: boolean }) {
  const { session, profile, loading } = useAuth()
  if (loading) return <p className="center muted">Loading…</p>
  if (!session) return <Navigate to="/login" replace />
  if (!profile) return <p className="center muted">Setting up your account…</p>
  if (!profile.active) {
    return <p className="center">Your account has been paused. Please contact the egg organizer.</p>
  }
  if (admin && profile.role !== 'admin') return <Navigate to="/" replace />
  return <Layout>{children}</Layout>
}

function NotConfigured() {
  return (
    <main className="auth-page">
      <h1>Egg Orders</h1>
      <p>
        The app is not connected to its database yet. Copy <code>.env.example</code> to <code>.env</code> and fill in
        the Supabase URL and key (see README).
      </p>
    </main>
  )
}

export default function App() {
  if (!isConfigured) return <NotConfigured />
  return (
    <AuthProvider>
      <BrowserRouter>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/signup" element={<Signup />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/" element={<RequireAuth><OrderPage /></RequireAuth>} />
          <Route path="/profile" element={<RequireAuth><ProfilePage /></RequireAuth>} />
          <Route path="/admin" element={<RequireAuth admin><AdminWeek /></RequireAuth>} />
          <Route path="/admin/residents" element={<RequireAuth admin><AdminResidents /></RequireAuth>} />
          <Route path="/admin/settings" element={<RequireAuth admin><AdminSettings /></RequireAuth>} />
          <Route path="/admin/history" element={<RequireAuth admin><AdminHistory /></RequireAuth>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </AuthProvider>
  )
}
