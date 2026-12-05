import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { Settings, Week } from './types'

/** Loads (and if needed creates) the current week plus building settings. */
export function useCurrentWeek() {
  const [week, setWeek] = useState<Week | null>(null)
  const [settings, setSettings] = useState<Settings | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)

  const reload = useCallback(async () => {
    setError('')
    const [w, s] = await Promise.all([
      supabase.rpc('current_week'),
      supabase.from('settings').select('*').eq('id', 1).single(),
    ])
    if (w.error) setError(w.error.message)
    else setWeek(w.data as Week)
    if (s.data) setSettings(s.data as Settings)
    setLoading(false)
  }, [])

  useEffect(() => {
    void reload()
  }, [reload])

  return { week, settings, error, loading, reload, setWeek }
}
