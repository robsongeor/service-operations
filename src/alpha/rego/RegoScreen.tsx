import { useMemo, useState } from 'react'
import JobsTableSortIcon from '../jobs/components/JobsTableSortIcon'
import PageHeader from '../shared/page-header/PageHeader'
import PageSettingsButton from '../shared/settings/PageSettingsButton'
import PageSettingsDialog from '../shared/settings/PageSettingsDialog'
import { isRoadRegistered } from '../equipment/compliance/equipmentCompliance'
import { equipmentIdentifierSearchValues } from '../equipment/identifiers/alternateFleetNumbers'
import { useOperationalScreenReady } from '../shared/data/OperationalScreenPerformanceContext'
import type { Equipment } from '../jobs/types/equipment.types'
import RegoRenewalDialog from './components/RegoRenewalDialog'
import { useRego } from './hooks/useRego'
import type { RegoTab } from './types/rego.types'
import { DEFAULT_REGO_PREFERENCES, loadRegoPreferences, saveRegoPreferences, type RegoSortKey } from './types/regoViewState.types'
import { formatRegoDateOnly, getRegoDueStatus, REGO_STATUS_LABELS } from './utils/regoRules'
import { buildRegoTableClipboard, copyRegoTable } from './utils/regoTableClipboard'
import './RegoScreen.css'

const tabs: { value: RegoTab; label: string }[] = [
    { value: 'attention', label: 'Action Required' }, { value: 'due-soon', label: 'Due Soon' },
    { value: 'expired', label: 'Expired' }, { value: 'missing', label: 'Missing Expiry' },
    { value: 'current', label: 'Current' }, { value: 'all', label: 'All' },
]
const needsRegoAttention = (status: 'expired' | 'due-soon' | 'current' | 'unknown') => status !== 'current'

export default function RegoScreen({ accountId }: { accountId: string }) {
    const { equipment, loading, error, reload, saveRenewal } = useRego()
    useOperationalScreenReady('REGO', !loading)
    const [tab, setTab] = useState<RegoTab>('attention')
    const [search, setSearch] = useState('')
    const [renewing, setRenewing] = useState<Equipment | null>(null)
    const [success, setSuccess] = useState('')
    const [settingsOpen, setSettingsOpen] = useState(false)
    const [preferences, setPreferences] = useState(() => accountId === 'account-pending' ? DEFAULT_REGO_PREFERENCES : loadRegoPreferences(accountId))
    const [dueSoonDraft, setDueSoonDraft] = useState(String(preferences.dueSoonDays))
    const [settingsError, setSettingsError] = useState('')
    const [copyStatus, setCopyStatus] = useState<{ type: 'success' | 'error'; message: string } | null>(null)

    const baseRows = useMemo(() => equipment.filter(isRoadRegistered).map((item) => ({
        equipment: item,
        customer: item.gr_Site?.gr_Customer?.gr_name || '',
        site: item.gr_Site?.gr_name || '',
        status: getRegoDueStatus(item.gr_regoexpiry, undefined, preferences.dueSoonDays),
    })), [equipment, preferences.dueSoonDays])
    const tabCounts = useMemo(() => ({
        attention: baseRows.filter((row) => needsRegoAttention(row.status)).length,
        'due-soon': baseRows.filter((row) => row.status === 'due-soon').length,
        expired: baseRows.filter((row) => row.status === 'expired').length,
        missing: baseRows.filter((row) => row.status === 'unknown').length,
        current: baseRows.filter((row) => row.status === 'current').length,
        all: baseRows.length,
    }), [baseRows])
    const sortedRows = useMemo(() => [...baseRows].sort((left, right) => {
        const value = (row: typeof left) => preferences.sort.key === 'customer' ? row.customer : preferences.sort.key === 'rego' ? row.equipment.gr_registrationnumber || '' : row.equipment.gr_regoexpiry || ''
        const a = value(left); const b = value(right)
        if (!a && !b) return 0
        if (!a) return 1
        if (!b) return -1
        return a.localeCompare(b, undefined, { sensitivity: 'base' }) * (preferences.sort.direction === 'ascending' ? 1 : -1)
    }), [baseRows, preferences.sort])
    const rows = useMemo(() => sortedRows.filter((row) => {
        if (tab === 'attention') return needsRegoAttention(row.status)
        if (tab === 'missing') return row.status === 'unknown'
        if (tab !== 'all') return row.status === tab
        return true
    }).filter((row) => !search.trim() || [...equipmentIdentifierSearchValues(row.equipment), row.equipment.gr_registrationnumber, row.equipment.gr_regoexpiry, row.customer, row.site].some((value) => value?.toLowerCase().includes(search.trim().toLowerCase()))), [search, sortedRows, tab])
    const attentionRows = useMemo(() => sortedRows.filter((row) => needsRegoAttention(row.status)), [sortedRows])

    const changeSort = (key: RegoSortKey) => {
        const next = { ...preferences, sort: { key, direction: preferences.sort.key === key && preferences.sort.direction === 'ascending' ? 'descending' as const : 'ascending' as const } }
        setPreferences(next)
        if (accountId !== 'account-pending') saveRegoPreferences(accountId, next)
    }
    const applySettings = () => {
        const days = Number(dueSoonDraft)
        if (!Number.isInteger(days) || days < 1 || days > 365) return setSettingsError('Enter a whole number from 1 to 365.')
        const next = { ...preferences, dueSoonDays: days }
        setPreferences(next)
        if (accountId !== 'account-pending') saveRegoPreferences(accountId, next)
        setSettingsError(''); setSettingsOpen(false)
    }
    const copyAttentionRegos = async () => {
        setCopyStatus(null)
        try {
            await copyRegoTable(buildRegoTableClipboard(attentionRows.map((row) => {
                const item = row.equipment
                const primary = item.gr_fleet || item.gr_serial || 'Unnamed equipment'
                const details = [item.gr_make, item.gr_model, item.gr_fleet && item.gr_serial ? `S/N ${item.gr_serial}` : ''].filter(Boolean).join(' ')
                return { status: REGO_STATUS_LABELS[row.status] as 'Due Soon' | 'Expired' | 'Expiry Not Recorded', expiry: formatRegoDateOnly(item.gr_regoexpiry) || 'Not recorded', equipment: details ? `${primary} · ${details}` : primary, rego: item.gr_registrationnumber || 'Not recorded', customer: row.customer || 'Not recorded', site: row.site || 'Not recorded' }
            })))
            setCopyStatus({ type: 'success', message: `Copied ${attentionRows.length} REGO record${attentionRows.length === 1 ? '' : 's'} requiring attention.` })
        } catch { setCopyStatus({ type: 'error', message: 'The REGO table could not be copied. Check clipboard permission and try again.' }) }
    }

    return <main className="wof-screen rego-screen">
        <PageHeader eyebrow="Compliance Operations" title="REGO Management" subtitle="See upcoming registration renewals and record the new expiry as each REGO is renewed." actions={<PageSettingsButton active={settingsOpen} visibleLabel="Settings" title="REGO Table Settings" onClick={() => { setDueSoonDraft(String(preferences.dueSoonDays)); setSettingsError(''); setCopyStatus(null); setSettingsOpen(true) }} />} />
        {success && <div className="wof-success" role="status">{success}</div>}
        <div className="wof-controls"><div className="wof-tabs" role="tablist" aria-label="REGO register filters">{tabs.map((item) => <button key={item.value} type="button" role="tab" aria-selected={tab === item.value} className={tab === item.value ? 'active' : ''} onClick={() => setTab(item.value)}>{item.label} <span>{tabCounts[item.value]}</span></button>)}</div><input type="search" aria-label="Search REGO records" placeholder="Search equipment, REGO, customer or site…" value={search} onChange={(event) => setSearch(event.target.value)} /></div>
        {loading && <div className="wof-state">Loading REGO records…</div>}
        {error && <div className="wof-state error"><p>{error}</p><button type="button" onClick={() => void reload()}>Try again</button></div>}
        {!loading && !error && <div className="wof-table-wrap"><table><thead><tr><th>Equipment</th><th><button type="button" onClick={() => changeSort('rego')}>REGO <JobsTableSortIcon active={preferences.sort.key === 'rego'} direction={preferences.sort.direction} /></button></th><th><button type="button" onClick={() => changeSort('customer')}>Customer <JobsTableSortIcon active={preferences.sort.key === 'customer'} direction={preferences.sort.direction} /></button></th><th>Site</th><th><button type="button" onClick={() => changeSort('expiry')}>REGO Expiry <JobsTableSortIcon active={preferences.sort.key === 'expiry'} direction={preferences.sort.direction} /></button></th><th>Status</th><th>Action</th></tr></thead><tbody>{rows.map(({ equipment: item, customer, site, status }) => <tr key={item.gr_equipmentid} data-attention={needsRegoAttention(status)}><td><span className="rego-equipment-summary"><strong>{item.gr_fleet || item.gr_serial || 'Unnamed equipment'}</strong><small>{[item.gr_make, item.gr_model, item.gr_serial && `S/N ${item.gr_serial}`].filter(Boolean).join(' · ') || 'No equipment details'}</small></span></td><td>{item.gr_registrationnumber || '—'}</td><td>{customer || 'No customer recorded'}</td><td>{site || 'No site recorded'}</td><td>{formatRegoDateOnly(item.gr_regoexpiry) || 'No expiry recorded'}</td><td><span className={`wof-workflow ${status}`}>{REGO_STATUS_LABELS[status]}</span></td><td><button type="button" className={`wof-row-action ${needsRegoAttention(status) ? 'primary' : 'subtle'}`} onClick={() => { setSuccess(''); setRenewing(item) }}>{needsRegoAttention(status) ? 'Record renewal' : 'Update REGO'}</button></td></tr>)}{rows.length === 0 && <tr><td colSpan={7} className="wof-empty">No REGO records match this view.</td></tr>}</tbody></table></div>}
        {renewing && <RegoRenewalDialog equipment={renewing} onClose={() => setRenewing(null)} onSave={async (input) => { const updated = await saveRenewal(renewing, input); setSuccess(`${updated.gr_registrationnumber || 'REGO'} renewed to ${formatRegoDateOnly(updated.gr_regoexpiry)}.`) }} />}
        <PageSettingsDialog open={settingsOpen} title="REGO Table Settings" description="Configure the REGO due-soon window and copy the current action list." onCancel={() => { setSettingsOpen(false); setSettingsError(''); setCopyStatus(null) }} onApply={applySettings} applyLabel="Save">
            <label className="wof-setting-field"><span>Due soon threshold</span><input type="number" min="1" max="365" step="1" value={dueSoonDraft} onChange={(event) => { setDueSoonDraft(event.target.value); setSettingsError('') }} /><small>Show REGOs as due soon this many days before their expiry date.</small>{settingsError && <strong role="alert">{settingsError}</strong>}</label>
            <section className="wof-copy-setting" aria-labelledby="rego-copy-setting-title"><h3 id="rego-copy-setting-title">Email REGO action list</h3><p>Copy expired, due-soon, and missing-expiry REGOs as an email-ready table.</p><button type="button" disabled={loading || attentionRows.length === 0} onClick={() => void copyAttentionRegos()}>Copy Action Required REGOs ({attentionRows.length})</button>{copyStatus && <small className={copyStatus.type} role={copyStatus.type === 'error' ? 'alert' : 'status'}>{copyStatus.message}</small>}</section>
        </PageSettingsDialog>
    </main>
}
