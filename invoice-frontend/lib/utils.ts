import type { InvoiceStatus } from './api'

// Record<InvoiceStatus, …> must have a key for every status: forget one and
// TypeScript reports it here, instead of a badge silently rendering unstyled.
export const statusColors: Record<InvoiceStatus, string> = {
  draft: 'bg-gray-500/20 text-gray-600 dark:text-gray-300',
  sent: 'bg-blue-500/15 text-blue-500',
  paid: 'bg-green-500/20 text-green-400',
  // Used as the "won't pay" marker → strong red danger.
  overdue: 'bg-red-500/25 text-red-600 dark:text-red-400 font-semibold',
}

export const statusLabels: Record<InvoiceStatus, string> = {
  draft: 'Draft',
  sent: 'Sent',
  paid: 'Paid',
  overdue: "Won't pay",
}

// Turns whatever a `catch` received into a message we can show the user.
// JS lets you `throw` any value (an Error, a string, an object), so a caught
// value is `unknown` until we check what it is. ApiError extends Error, so API
// failures land in the first branch with the server's message.
export function getErrorMessage(e: unknown, fallback: string): string {
  if (e instanceof Error && e.message) return e.message
  if (typeof e === 'string' && e) return e
  return fallback
}

export function formatCurrency(value: number): string {
  return new Intl.NumberFormat('lt-LT', { style: 'currency', currency: 'EUR' }).format(value)
}

// Add one calendar month to a YYYY-MM-DD string (parsed as a local date to
// avoid timezone off-by-one). Used to auto-set an invoice due date a month out.
export function addOneMonth(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number)
  if (!y || !m || !d) return dateStr
  // `m` is 1-based, so month index `m` is the next month. Clamp the day to that
  // month's last day: 31 Jan → 28/29 Feb, not 3 Mar (setMonth would overflow).
  const lastDayOfNextMonth = new Date(y, m + 1, 0).getDate()
  const dt = new Date(y, m, Math.min(d, lastDayOfNextMonth))
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

// Friendly, compact date (e.g. "1 Aug 2026") from an ISO/date string. Falls back
// to the raw value if it can't be parsed. Used instead of printing raw ISO.
export function formatDate(value?: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  if (isNaN(d.getTime())) return value.split('T')[0]
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

// Today as YYYY-MM-DD in the user's own timezone. toISOString() would give the
// UTC day, which is still yesterday just after midnight in Lithuania.
export function localToday(): string {
  const d = new Date()
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
}

// Invoice line-item units, as they print on the PDF. Older invoices may carry a
// unit that's no longer offered (e.g. "pcs" before it became "vnt.") — the
// selects keep such a value as an extra option instead of silently dropping it.
export const INVOICE_UNITS = ['h', 'vnt.', 'mėn.', 'm²', 'm', 'kg']

// Force a file download from a (blob) URL with an explicit filename. Opening a
// blob in a new tab loses the name (the browser saves it as a random blob id),
// so downloads go through an <a download> click instead.
export function triggerDownload(url: string, filename: string): void {
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
}

// Fired after any mutation that changes revenue/paid/unpaid totals so the
// global StatsBar can re-fetch. Pages call refreshStats() after such changes.
export const STATS_REFRESH_EVENT = 'stats:refresh'
export function refreshStats(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(STATS_REFRESH_EVENT))
}
