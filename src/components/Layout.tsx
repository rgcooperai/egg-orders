import type { ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { useAuth } from '../auth'

export default function Layout({ children }: { children: ReactNode }) {
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'admin'
  return (
    <div className="shell">
      <header className="topbar no-print">
        <span className="brand">🥚 Egg Orders</span>
        <nav>
          <NavLink to="/" end>My order</NavLink>
          {isAdmin && <NavLink to="/admin" end>This week</NavLink>}
          {isAdmin && <NavLink to="/admin/residents">Residents</NavLink>}
          {isAdmin && <NavLink to="/admin/history">History</NavLink>}
          {isAdmin && <NavLink to="/admin/settings">Settings</NavLink>}
          <NavLink to="/profile">Profile</NavLink>
        </nav>
      </header>
      <main className="content">{children}</main>
    </div>
  )
}
