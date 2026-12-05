export type Role = 'resident' | 'admin'

export interface Profile {
  id: string
  full_name: string
  phone: string
  email: string
  unit: string
  role: Role
  active: boolean
  reminders: boolean
  created_at: string
}

export interface Settings {
  id: number
  price_per_dozen: number
  cutoff_dow: number
  cutoff_time: string
  timezone: string
  max_per_order: number
  reminders_enabled: boolean
}

export type WeekStatus = 'open' | 'delivered' | 'skipped'

export interface Week {
  id: number
  delivery_date: string
  cutoff_at: string
  status: WeekStatus
  price_per_dozen: number
  delivered_at: string | null
  created_at: string
}

export interface Order {
  id: number
  week_id: number
  resident_id: string | null
  quantity: number
  picked_up: boolean
  updated_at: string
}
