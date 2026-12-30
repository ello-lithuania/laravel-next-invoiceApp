'use client'
import { useState } from 'react'
import { formatDate, localToday } from '@/lib/utils'

interface PaidDateProps {
  paidAt?: string | null
  onChange: (date: string) => void
}

// The day a paid invoice's money arrived. Click to correct it — this date
// decides which year the income counts in.
export default function PaidDate({ paidAt, onChange }: PaidDateProps) {
  const [editing, setEditing] = useState(false)
  if (!paidAt) return null
  const current = paidAt.split('T')[0]

  if (!editing) {
    return (
      <button
        type="button"
        onClick={() => setEditing(true)}
        title="Change the date the money arrived"
        className="text-[11px] tabular-nums whitespace-nowrap t-text-muted hover:underline"
      >
        {formatDate(current)}
      </button>
    )
  }

  // Saved on blur, not on change: a date input also fires change while the year
  // is still being typed.
  const save = (value: string) => {
    setEditing(false)
    if (value && value !== current) onChange(value)
  }

  return (
    <input
      type="date"
      aria-label="Paid on"
      autoFocus
      defaultValue={current}
      max={localToday()}
      onBlur={(e) => save(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') setEditing(false)
      }}
      className="px-1 py-0.5 text-[11px] rounded border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-800 dark:text-gray-100"
    />
  )
}
