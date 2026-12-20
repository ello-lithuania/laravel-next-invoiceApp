'use client'
import { useState, useCallback, useEffect, useRef } from 'react'
import Link from 'next/link'
import { toast } from 'react-toastify'
import { monthlyPlans, clients as clientsApi, MonthlyPlan, MonthlyPlanPayload, Client } from '@/lib/api'
import { Skeleton } from '@/components/Skeleton'
import ConfirmModal from '@/components/ConfirmModal'
import SearchableSelect from '@/components/SearchableSelect'
import StatusBadge from '@/components/StatusBadge'
import { useApiData } from '@/lib/useApiData'
import { useRefetchOnReturn } from '@/lib/useRefetchOnReturn'
import { formatCurrency, getErrorMessage } from '@/lib/utils'

// Monthly plans: a cheat sheet of who pays how much each month and for what,
// and — for the plans that get an invoice — whether this month's is out yet.

type Filter = 'all' | 'todo' | 'invoiced' | 'no-invoice'

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
const monthLabel = (d: Date) => d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })
const firstOfThisMonth = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), 1) }
const sum = (ps: MonthlyPlan[]) => ps.reduce((s, p) => s + Number(p.amount), 0)
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
const hasInvoice = (p: MonthlyPlan) => (p.invoices?.length ?? 0) > 0

const inputCls = 'w-full p-3 bg-white dark:bg-gray-900/30 border border-gray-200 dark:border-gray-700/60 rounded-lg text-gray-800 dark:text-gray-100 placeholder-gray-400 dark:placeholder-gray-500 focus:border-blue-500 focus:outline-hidden transition-colors'
const labelCls = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5'

function PlansSkeleton() {
  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <div>
          <Skeleton className="h-9 w-48 mb-2" />
          <Skeleton className="h-5 w-72" />
        </div>
        <Skeleton className="h-12 w-36 rounded-xl" />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[1, 2, 3].map(i => <Skeleton key={i} className="h-28 w-full rounded-xl" />)}
      </div>
      <Skeleton className="h-10 w-full max-w-lg rounded-lg" />
      <Skeleton className="h-80 w-full rounded-xl" />
    </div>
  )
}

// What happened with this plan's invoice in the month being viewed.
function MonthStatus({ plan, isPast }: { plan: MonthlyPlan; isPast: boolean }) {
  if (!plan.invoiced) {
    return <span className="text-xs text-gray-400 dark:text-gray-500">No invoice needed</span>
  }
  const [inv, ...more] = plan.invoices ?? []
  if (inv) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        <Link href={`/invoices/edit?id=${inv.id}`} className="inline-flex items-center gap-1 text-sm font-medium text-green-600 dark:text-green-400 hover:underline tabular-nums">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M5 13l4 4L19 7" />
          </svg>
          {inv.series}-{String(inv.number).padStart(4, '0')}
        </Link>
        <StatusBadge status={inv.status} />
        {more.length > 0 && <span className="text-xs text-gray-400 dark:text-gray-500 tabular-nums" title="More invoices for this plan in this month">+{more.length}</span>}
      </div>
    )
  }
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400 whitespace-nowrap">
      {isPast ? 'Not invoiced' : 'Not invoiced yet'}
    </span>
  )
}

function ClientCell({ plan }: { plan: MonthlyPlan }) {
  return (
    <div className="min-w-0">
      {plan.client_id ? (
        <Link href={`/clients/view?id=${plan.client_id}`} className="font-medium text-gray-800 dark:text-gray-100 hover:underline">{plan.client?.name ?? plan.client_name}</Link>
      ) : (
        <span className="font-medium text-gray-800 dark:text-gray-100">{plan.client_name}</span>
      )}
      {!plan.client_id && (
        <span className="ml-2 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold align-middle whitespace-nowrap" style={{ background: 'var(--t-bg-elevated)', color: 'var(--t-text-muted)' }} title="Typed by hand — not in your clients list">
          Not in clients
        </span>
      )}
    </div>
  )
}

function InvoiceKindBadge({ invoiced }: { invoiced: boolean }) {
  return invoiced ? (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap" style={{ background: 'var(--t-accent-soft)', color: 'var(--t-accent)' }}>Invoice</span>
  ) : (
    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium whitespace-nowrap bg-gray-500/10 text-gray-500 dark:text-gray-400">No invoice</span>
  )
}

const iconBtn = 'p-1.5 text-gray-500 dark:text-gray-400 rounded-lg transition-colors'

function RowActions({ plan, onEdit, onDelete }: { plan: MonthlyPlan; onEdit: () => void; onDelete: () => void }) {
  const done = hasInvoice(plan)
  return (
    <div className="flex items-center justify-end gap-1">
      {plan.invoiced && (
        <Link
          href={`/invoices/new?plan=${plan.id}`}
          className={done
            ? 'px-3 py-1.5 rounded-lg text-xs font-medium border border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors whitespace-nowrap'
            : 'btn-gradient px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap bd-clip-sm'}
          title={done ? 'This month is invoiced — create another one anyway' : 'New invoice prefilled from this plan'}
        >
          Create invoice
        </Link>
      )}
      <button onClick={onEdit} aria-label={`Edit plan for ${plan.client_name}`} title="Edit" className={`${iconBtn} hover:text-blue-500 hover:bg-blue-500/10`}>
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
        </svg>
      </button>
      <button onClick={onDelete} aria-label={`Delete plan for ${plan.client_name}`} title="Delete" className={`${iconBtn} hover:text-red-400 hover:bg-red-500/10`}>
        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
        </svg>
      </button>
    </div>
  )
}

// Add / edit dialog. Remounted (via key) each time it opens, so its state
// always starts from the plan being edited.
function PlanFormModal({ plan, clients, onClose, onSaved }: { plan: MonthlyPlan | null; clients: Client[]; onClose: () => void; onSaved: () => void }) {
  const [mode, setMode] = useState<'list' | 'manual'>(plan ? (plan.client_id ? 'list' : 'manual') : (clients.length ? 'list' : 'manual'))
  const [clientId, setClientId] = useState(plan?.client_id ? String(plan.client_id) : '')
  const [clientName, setClientName] = useState(plan && !plan.client_id ? plan.client_name : '')
  const [amount, setAmount] = useState(plan ? String(Number(plan.amount)) : '')
  const [services, setServices] = useState(plan?.services ?? '')
  const [invoiced, setInvoiced] = useState(plan?.invoiced ?? true)
  const [saving, setSaving] = useState(false)
  const nameRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const switchMode = (m: 'list' | 'manual') => {
    setMode(m)
    if (m === 'manual') setTimeout(() => nameRef.current?.focus(), 20)
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    // Accept "12,50" as well as "12.50".
    const amt = Number(amount.trim().replace(',', '.'))
    if (mode === 'list' && !clientId) { toast.error('Pick a client'); return }
    if (mode === 'manual' && !clientName.trim()) { toast.error('Enter the client name'); return }
    if (amount.trim() === '' || !Number.isFinite(amt) || amt < 0) { toast.error('Enter a valid monthly amount'); return }

    const payload: MonthlyPlanPayload = {
      client_id: mode === 'list' ? Number(clientId) : null,
      client_name: mode === 'manual' ? clientName.trim() : null,
      amount: amt,
      services: services.trim() || null,
      invoiced,
    }
    setSaving(true)
    try {
      if (plan) await monthlyPlans.update(plan.id, payload)
      else await monthlyPlans.create(payload)
      toast.success(plan ? 'Plan updated' : 'Plan added')
      onSaved()
    } catch (err: unknown) {
      toast.error(getErrorMessage(err, 'Failed to save the plan'))
      setSaving(false)
    }
  }

  const segBtn = (active: boolean) =>
    `flex-1 px-3 py-2 text-sm font-medium rounded-md transition-colors ${active ? '' : 'text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-100'}`

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="plan-form-title">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-xs" onClick={onClose} />
      <form onSubmit={submit} className="relative bg-white dark:bg-gray-800 rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto animate-in prism-card">
        <div className="p-6 space-y-5">
          <h3 id="plan-form-title" className="text-lg font-semibold text-gray-800 dark:text-gray-100">{plan ? 'Edit monthly plan' : 'New monthly plan'}</h3>

          <div>
            <span className={labelCls}>Client</span>
            <div className="flex gap-1 p-1 mb-2 rounded-lg" style={{ background: 'var(--t-bg-elevated)' }}>
              <button type="button" onClick={() => switchMode('list')} className={segBtn(mode === 'list')} style={mode === 'list' ? { background: 'var(--t-bg-card)', color: 'var(--t-accent)' } : undefined} aria-pressed={mode === 'list'}>
                From clients list
              </button>
              <button type="button" onClick={() => switchMode('manual')} className={segBtn(mode === 'manual')} style={mode === 'manual' ? { background: 'var(--t-bg-card)', color: 'var(--t-accent)' } : undefined} aria-pressed={mode === 'manual'}>
                Type a name
              </button>
            </div>
            {mode === 'list' ? (
              clients.length ? (
                <SearchableSelect
                  value={clientId}
                  onChange={setClientId}
                  options={clients.map(c => ({ value: String(c.id), label: c.name }))}
                  allLabel="Select a client…"
                  placeholder="Search clients…"
                />
              ) : (
                <p className="text-sm text-gray-500 dark:text-gray-400">No clients yet — type a name instead, or <Link href="/clients/new" className="font-medium" style={{ color: 'var(--t-accent)' }}>add a client</Link>.</p>
              )
            ) : (
              <input ref={nameRef} value={clientName} onChange={e => setClientName(e.target.value)} maxLength={255} placeholder="e.g. Jonas, Kirpykla „Rūta“" className={inputCls} />
            )}
          </div>

          <div>
            <label htmlFor="plan-amount" className={labelCls}>Amount per month (€)</label>
            <input id="plan-amount" value={amount} onChange={e => setAmount(e.target.value)} inputMode="decimal" placeholder="0.00" className={`${inputCls} tabular-nums`} />
          </div>

          <div>
            <label htmlFor="plan-services" className={labelCls}>Services</label>
            <textarea id="plan-services" value={services} onChange={e => setServices(e.target.value)} rows={4} maxLength={5000} placeholder="What's included, e.g. 4 social posts, website updates, 2 h support" className={`${inputCls} resize-y`} />
          </div>

          <label className="flex items-start gap-3 cursor-pointer select-none">
            <input type="checkbox" checked={invoiced} onChange={e => setInvoiced(e.target.checked)} className="mt-0.5 w-4 h-4 rounded" style={{ accentColor: 'var(--t-accent)' }} />
            <span>
              <span className="block text-sm font-medium text-gray-700 dark:text-gray-300">Issue an invoice every month</span>
              <span className="block text-xs text-gray-500 dark:text-gray-400">Untick for clients who pay without an invoice.</span>
            </span>
          </label>
        </div>

        <div className="flex items-center justify-end gap-3 px-6 py-4 bg-gray-50 dark:bg-gray-700/30 border-t border-gray-200 dark:border-gray-700/60">
          <button type="button" onClick={onClose} className="px-4 py-2 text-sm font-medium text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="btn-gradient px-5 py-2 text-sm font-medium rounded-lg disabled:opacity-60 bd-clip-sm">
            {saving ? 'Saving…' : plan ? 'Save changes' : 'Add plan'}
          </button>
        </div>
      </form>
    </div>
  )
}

export default function MonthlyPlans() {
  const [month, setMonth] = useState(firstOfThisMonth)
  const [filter, setFilter] = useState<Filter>('all')
  const [editor, setEditor] = useState<{ plan: MonthlyPlan | null } | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<MonthlyPlan | null>(null)

  const fetchPlans = useCallback(() => monthlyPlans.list(monthKey(month)), [month])
  const { data, loading, reload } = useApiData(fetchPlans, { errorMessage: 'Failed to load monthly plans' })
  const fetchClients = useCallback(() => clientsApi.list(), [])
  const { data: clientList } = useApiData(fetchClients, { errorMessage: 'Failed to load clients' })
  useRefetchOnReturn(reload)

  const closeEditor = useCallback(() => setEditor(null), [])

  if (loading && !data) return <PlansSkeleton />

  const plans = data ?? []
  const withInvoice = plans.filter(p => p.invoiced)
  const withoutInvoice = plans.filter(p => !p.invoiced)
  const done = withInvoice.filter(hasInvoice)
  const todo = withInvoice.filter(p => !hasInvoice(p))
  const donePct = withInvoice.length ? (done.length / withInvoice.length) * 100 : 0

  const thisMonth = firstOfThisMonth()
  const isCurrent = month.getTime() === thisMonth.getTime()
  const isPast = month < thisMonth
  const shiftMonth = (delta: number) => setMonth(m => new Date(m.getFullYear(), m.getMonth() + delta, 1))

  const shown = filter === 'todo' ? todo : filter === 'invoiced' ? withInvoice : filter === 'no-invoice' ? withoutInvoice : plans
  const filters: { key: Filter; label: string; count: number }[] = [
    { key: 'all', label: 'All', count: plans.length },
    { key: 'todo', label: 'To invoice', count: todo.length },
    { key: 'invoiced', label: 'With invoice', count: withInvoice.length },
    { key: 'no-invoice', label: 'Without invoice', count: withoutInvoice.length },
  ]

  const doDelete = async () => {
    const plan = confirmDelete
    setConfirmDelete(null)
    if (!plan) return
    try {
      await monthlyPlans.delete(plan.id)
      toast.success('Plan deleted')
      reload()
    } catch (e: unknown) {
      toast.error(getErrorMessage(e, 'Failed to delete the plan'))
    }
  }

  const addButton = (
    <button
      onClick={() => setEditor({ plan: null })}
      className="w-full sm:w-auto text-center btn-gradient px-6 py-3 rounded-xl font-medium transition-colors flex items-center justify-center gap-2 bd-clip-sm"
    >
      <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
      </svg>
      Add Plan
    </button>
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-bold text-gray-800 dark:text-gray-100 mb-2">Monthly Plans</h1>
          <p className="text-gray-500 dark:text-gray-400">Who pays how much each month, and for what</p>
        </div>
        {addButton}
      </div>

      {/* Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700/60 prism-card p-5">
          <p className="text-[11px] uppercase tracking-wider text-gray-400 dark:text-gray-500">Monthly total</p>
          <p className="text-2xl font-bold tabular-nums mt-1" style={{ color: 'var(--t-accent)' }}>{formatCurrency(sum(plans))}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{plural(plans.length, 'plan')}</p>
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700/60 prism-card p-5">
          <p className="text-[11px] uppercase tracking-wider text-gray-400 dark:text-gray-500">With invoice</p>
          <p className="text-2xl font-bold tabular-nums mt-1 text-gray-800 dark:text-gray-100">{formatCurrency(sum(withInvoice))}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1 tabular-nums">{done.length} of {withInvoice.length} invoiced in {month.toLocaleDateString('en-GB', { month: 'long' })}</p>
          {withInvoice.length > 0 && (
            <div className="w-full h-1.5 rounded-full overflow-hidden mt-2" style={{ background: 'var(--t-bg-elevated)' }}>
              <div className="h-full rounded-full transition-all duration-500" style={{ width: `${donePct}%`, background: '#16a34a' }} />
            </div>
          )}
        </div>
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700/60 prism-card p-5">
          <p className="text-[11px] uppercase tracking-wider text-gray-400 dark:text-gray-500">Without invoice</p>
          <p className="text-2xl font-bold tabular-nums mt-1 text-gray-800 dark:text-gray-100">{formatCurrency(sum(withoutInvoice))}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{plural(withoutInvoice.length, 'plan')}</p>
        </div>
      </div>

      {/* Month + filters */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {filters.map(f => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={`px-3 py-1.5 rounded-full text-sm font-medium transition-colors ${filter === f.key ? 'btn-gradient' : 'text-gray-600 dark:text-gray-300 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700/50'}`}
            >
              {f.label} <span className="tabular-nums opacity-70">{f.count}</span>
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          {!isCurrent && (
            <button onClick={() => setMonth(firstOfThisMonth())} className="text-sm font-medium px-2" style={{ color: 'var(--t-accent)' }}>This month</button>
          )}
          <div className="flex items-center rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800">
            <button onClick={() => shiftMonth(-1)} aria-label="Previous month" className="px-3 py-1.5 text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-100 transition-colors">←</button>
            <span className="px-2 py-1.5 text-sm font-medium text-gray-700 dark:text-gray-200 min-w-[9rem] text-center tabular-nums">{monthLabel(month)}</span>
            <button onClick={() => shiftMonth(1)} aria-label="Next month" className="px-3 py-1.5 text-gray-500 dark:text-gray-400 hover:text-gray-800 dark:hover:text-gray-100 transition-colors">→</button>
          </div>
        </div>
      </div>

      {shown.length === 0 ? (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700/60 prism-card p-12 text-center">
          <svg className="w-12 h-12 mx-auto mb-3 text-gray-300 dark:text-gray-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
          </svg>
          {plans.length === 0 ? (
            <>
              <p className="font-medium text-gray-600 dark:text-gray-300">No monthly plans yet</p>
              <p className="text-sm mt-1 text-gray-500 dark:text-gray-400">Add each client&apos;s monthly amount and services so you don&apos;t have to remember them</p>
            </>
          ) : filter === 'todo' ? (
            <>
              <p className="font-medium text-gray-600 dark:text-gray-300">All invoices for {monthLabel(month)} are out</p>
              <button onClick={() => setFilter('all')} className="text-sm mt-1 font-medium" style={{ color: 'var(--t-accent)' }}>Show all plans</button>
            </>
          ) : (
            <>
              <p className="font-medium text-gray-600 dark:text-gray-300">No plans match this filter</p>
              <button onClick={() => setFilter('all')} className="text-sm mt-1 font-medium" style={{ color: 'var(--t-accent)' }}>Show all plans</button>
            </>
          )}
        </div>
      ) : (
        <div className="bg-white dark:bg-gray-800 shadow-xs rounded-xl border border-gray-200 dark:border-gray-700/60 prism-card overflow-hidden">
          {/* Desktop table */}
          <div className="hidden xl:block overflow-x-auto">
            <table className="w-full">
              <thead className="text-xs uppercase text-gray-400 dark:text-gray-500 bg-gray-50 dark:bg-gray-700/50">
                <tr className="border-b border-gray-200 dark:border-gray-700/60">
                  <th className="px-6 py-3.5 text-left font-medium tracking-wider">Client</th>
                  <th className="px-6 py-3.5 text-left font-medium tracking-wider">Services</th>
                  <th className="px-6 py-3.5 text-right font-medium tracking-wider">Per month</th>
                  <th className="px-6 py-3.5 text-left font-medium tracking-wider">{monthLabel(month)}</th>
                  <th className="px-6 py-3.5 text-right font-medium tracking-wider">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 dark:divide-gray-700/60">
                {shown.map(plan => (
                  <tr key={plan.id} className="align-top hover:bg-gray-50 dark:hover:bg-gray-700/20 transition-colors">
                    <td className="px-6 py-4"><ClientCell plan={plan} /></td>
                    <td className="px-6 py-4 text-sm text-gray-600 dark:text-gray-300 whitespace-pre-line max-w-md">
                      {plan.services || <span className="text-gray-400 dark:text-gray-500">—</span>}
                    </td>
                    <td className="px-6 py-4 text-right font-semibold text-gray-800 dark:text-gray-100 tabular-nums whitespace-nowrap">{formatCurrency(Number(plan.amount))}</td>
                    <td className="px-6 py-4"><MonthStatus plan={plan} isPast={isPast} /></td>
                    <td className="px-6 py-4">
                      <RowActions plan={plan} onEdit={() => setEditor({ plan })} onDelete={() => setConfirmDelete(plan)} />
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-gray-200 dark:border-gray-700/60 bg-gray-50 dark:bg-gray-700/30">
                  <td colSpan={2} className="px-6 py-3 text-sm text-gray-500 dark:text-gray-400">{plural(shown.length, 'plan')}</td>
                  <td className="px-6 py-3 text-right font-bold tabular-nums whitespace-nowrap" style={{ color: 'var(--t-accent)' }}>{formatCurrency(sum(shown))}</td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Mobile cards */}
          <div className="xl:hidden divide-y divide-gray-100 dark:divide-gray-700/60">
            {shown.map(plan => (
              <div key={plan.id} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <ClientCell plan={plan} />
                  <span className="font-semibold text-gray-800 dark:text-gray-100 tabular-nums whitespace-nowrap">{formatCurrency(Number(plan.amount))}</span>
                </div>
                {plan.services && <p className="text-sm text-gray-600 dark:text-gray-300 whitespace-pre-line">{plan.services}</p>}
                <div className="flex flex-wrap items-center gap-2">
                  <InvoiceKindBadge invoiced={plan.invoiced} />
                  {plan.invoiced && <MonthStatus plan={plan} isPast={isPast} />}
                </div>
                <RowActions plan={plan} onEdit={() => setEditor({ plan })} onDelete={() => setConfirmDelete(plan)} />
              </div>
            ))}
            <div className="p-4 flex items-center justify-between bg-gray-50 dark:bg-gray-700/30">
              <span className="text-sm text-gray-500 dark:text-gray-400">{plural(shown.length, 'plan')}</span>
              <span className="font-bold tabular-nums" style={{ color: 'var(--t-accent)' }}>{formatCurrency(sum(shown))}</span>
            </div>
          </div>
        </div>
      )}

      {editor && (
        <PlanFormModal
          key={editor.plan?.id ?? 'new'}
          plan={editor.plan}
          clients={clientList ?? []}
          onClose={closeEditor}
          onSaved={() => { setEditor(null); reload() }}
        />
      )}

      <ConfirmModal
        open={confirmDelete !== null}
        title="Delete plan"
        message={confirmDelete ? `Delete the monthly plan for ${confirmDelete.client_name}? Invoices already issued for it stay.` : ''}
        confirmLabel="Delete"
        variant="danger"
        onConfirm={doDelete}
        onCancel={() => setConfirmDelete(null)}
      />
    </div>
  )
}
