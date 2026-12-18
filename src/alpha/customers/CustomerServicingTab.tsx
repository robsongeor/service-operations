import { useMemo, useState } from 'react'
import type { Equipment } from '../jobs/types/equipment.types'
import type { EquipmentServicePlan } from '../equipment/servicePlans/equipmentServicePlan.types'
import { SERVICE_TYPE_OPTIONS } from '../equipment/servicePlans/equipmentServicePlan.types'
import { calculateHoursRemaining } from '../equipment/servicePlans/servicePlanStatus'
import EquipmentDataQualityIndicator from '../equipment/components/EquipmentDataQualityIndicator'
import { getEquipmentOwnershipLabel } from '../equipment/types/equipmentOwnership.types'
import {
    EQUIPMENT_SERVICING_STATUSES,
    EQUIPMENT_SERVICING_STATUS_OPTIONS,
    resolveEquipmentServicingStatus,
    type EquipmentServicingStatus,
} from '../equipment/types/equipmentServicingStatus'
import { formatWofDateOnly } from '../wof/utils/wofRules'
import EditDrawerConfirmation from '../shared/drawer/EditDrawerConfirmation'
import TableSortButton from '../shared/table/TableSortButton'
import {
    MAINTENANCE_PROFILES,
    type MaintenanceProfile,
} from '../equipment/servicePlans/maintenanceConfiguration'
import { resolveCustomerServicingMeterBasis } from './customerServicingHours'
import { currentNewZealandDateOnly } from '../shared/dates/dateOnly'
import {
    customerServicingCsvFilename,
    customerServicingCsvText,
    type CustomerEquipmentMaintenance,
} from './customerServicingCsv'

export type { CustomerEquipmentMaintenance } from './customerServicingCsv'

type Props = {
    customerName: string
    equipment: Equipment[]
    maintenanceByEquipment: ReadonlyMap<string, CustomerEquipmentMaintenance>
    canManage: boolean
    canManageProfiles: boolean
    isSaving: boolean
    onOpenEquipment?: (equipment: Equipment) => void
    onUpdateStatuses: (
        equipment: readonly Equipment[],
        status: EquipmentServicingStatus,
    ) => Promise<{ succeeded: string[]; failures: Array<{ equipmentId: string; message: string }> }>
    onUpdateProfiles: (
        equipment: readonly Equipment[],
        profile: MaintenanceProfile,
    ) => Promise<{ succeeded: string[]; failures: Array<{ equipmentId: string; message: string }> }>
}

type CustomerServicingSort = {
    column: 'fleet' | 'hoursRemaining' | 'dueDate'
    direction: 'ascending' | 'descending'
}

const display = (value?: string | number | null) => value == null || value === '' ? '—' : value
const numberFormatter = new Intl.NumberFormat('en-NZ')
const serviceTypeRank = new Map(SERVICE_TYPE_OPTIONS.map((option, index) => [option.value, index]))
const profileOptions = [
    { value: MAINTENANCE_PROFILES.HIGH_USAGE, label: 'High Usage — half timeframe' },
    { value: MAINTENANCE_PROFILES.STANDARD, label: 'Standard' },
    { value: MAINTENANCE_PROFILES.LOW_USAGE, label: 'Low Usage — double timeframe' },
] as const
const compactServicingStatusLabels: Record<EquipmentServicingStatus, string> = {
    [EQUIPMENT_SERVICING_STATUSES.NOT_CONFIGURED]: 'Unconfigured',
    [EQUIPMENT_SERVICING_STATUSES.ACTIVE]: 'Active',
    [EQUIPMENT_SERVICING_STATUSES.NOT_ACTIVE]: 'Inactive',
}
const defaultServicingStatus = `${EQUIPMENT_SERVICING_STATUSES.ACTIVE}` as const
const profileLabel = (value?: number | null) => [
    ...profileOptions,
    { value: MAINTENANCE_PROFILES.CUSTOM, label: 'Custom' } as const,
].find((option) => option.value === (value ?? MAINTENANCE_PROFILES.STANDARD))?.label ?? 'Not set'
const serviceTypeLabel = (value?: number | null) => SERVICE_TYPE_OPTIONS
    .find((option) => option.value === value)?.label ?? 'Service'

function latestCompletedService(plans: EquipmentServicePlan[]) {
    return [...plans]
        .filter((plan) => plan.gr_lastcompleteddate || plan.gr_lastcompletedhours != null)
        .sort((left, right) => (right.gr_lastcompleteddate ?? '').localeCompare(left.gr_lastcompleteddate ?? '')
            || (serviceTypeRank.get(right.gr_servicetype) ?? 0) - (serviceTypeRank.get(left.gr_servicetype) ?? 0))[0] ?? null
}

export default function CustomerServicingTab({
    customerName,
    equipment,
    maintenanceByEquipment,
    canManage,
    canManageProfiles,
    isSaving,
    onOpenEquipment,
    onUpdateStatuses,
    onUpdateProfiles,
}: Props) {
    const [query, setQuery] = useState('')
    const [siteId, setSiteId] = useState('all')
    const [ownership, setOwnership] = useState('all')
    const [status, setStatus] = useState<'all' | `${EquipmentServicingStatus}`>(defaultServicingStatus)
    const [sort, setSort] = useState<CustomerServicingSort>({ column: 'fleet', direction: 'ascending' })
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
    const [pendingStatus, setPendingStatus] = useState<EquipmentServicingStatus | null>(null)
    const [selectedStatus, setSelectedStatus] = useState<EquipmentServicingStatus>(EQUIPMENT_SERVICING_STATUSES.ACTIVE)
    const [selectedProfile, setSelectedProfile] = useState<MaintenanceProfile>(MAINTENANCE_PROFILES.STANDARD)
    const [pendingProfile, setPendingProfile] = useState<MaintenanceProfile | null>(null)
    const [feedback, setFeedback] = useState('')
    const [error, setError] = useState('')

    const sites = useMemo(() => [...new Map(equipment.flatMap((item) => item.gr_Site
        ? [[item.gr_Site.gr_siteid, item.gr_Site.gr_name] as const]
        : [])).entries()].sort((left, right) => left[1].localeCompare(right[1])), [equipment])
    const counts = useMemo(() => equipment.reduce((result, item) => {
        result[resolveEquipmentServicingStatus(item.gr_servicingstatus)] += 1
        return result
    }, {
        [EQUIPMENT_SERVICING_STATUSES.NOT_CONFIGURED]: 0,
        [EQUIPMENT_SERVICING_STATUSES.ACTIVE]: 0,
        [EQUIPMENT_SERVICING_STATUSES.NOT_ACTIVE]: 0,
    }), [equipment])
    const filtered = useMemo(() => {
        const normalizedQuery = query.trim().toLowerCase()
        return equipment.filter((item) => {
            const currentStatus = resolveEquipmentServicingStatus(item.gr_servicingstatus)
            if (status !== 'all' && currentStatus !== Number(status)) return false
            if (siteId !== 'all' && item.gr_Site?.gr_siteid !== siteId) return false
            if (ownership === 'unclassified' && item.gr_ownershiptype != null) return false
            if (ownership !== 'all' && ownership !== 'unclassified' && item.gr_ownershiptype !== Number(ownership)) return false
            if (!normalizedQuery) return true
            return [item.gr_fleet, item.gr_serial, item.gr_make, item.gr_model, item.gr_Site?.gr_name]
                .some((value) => value?.toLowerCase().includes(normalizedQuery))
        }).sort((left, right) => {
            const fleetComparison = (left.gr_fleet ?? '').localeCompare(right.gr_fleet ?? '', undefined, { numeric: true, sensitivity: 'base' })
            if (sort.column === 'fleet') return fleetComparison * (sort.direction === 'ascending' ? 1 : -1)
            const leftMaintenance = maintenanceByEquipment.get(left.gr_equipmentid)
            const rightMaintenance = maintenanceByEquipment.get(right.gr_equipmentid)
            const leftPrimary = leftMaintenance?.primary ?? null
            const rightPrimary = rightMaintenance?.primary ?? null
            const leftMeter = resolveCustomerServicingMeterBasis(left.gr_currenthourmeter, leftMaintenance?.plans ?? [])
            const rightMeter = resolveCustomerServicingMeterBasis(right.gr_currenthourmeter, rightMaintenance?.plans ?? [])
            const leftRemaining = leftPrimary && leftMeter.effectiveHours != null
                ? calculateHoursRemaining(leftMeter.effectiveHours, leftPrimary.plan.gr_nextduehours)
                : null
            const rightRemaining = rightPrimary && rightMeter.effectiveHours != null
                ? calculateHoursRemaining(rightMeter.effectiveHours, rightPrimary.plan.gr_nextduehours)
                : null
            const direction = sort.direction === 'ascending' ? 1 : -1
            const leftDueDate = leftPrimary?.suggestedService?.date ?? leftPrimary?.plan.gr_nextduedate ?? null
            const rightDueDate = rightPrimary?.suggestedService?.date ?? rightPrimary?.plan.gr_nextduedate ?? null
            if (sort.column === 'hoursRemaining') {
                if (leftRemaining == null && rightRemaining == null) return fleetComparison
                if (leftRemaining == null) return 1
                if (rightRemaining == null) return -1
                const hoursComparison = (leftRemaining - rightRemaining) * direction
                if (hoursComparison) return hoursComparison
                if (leftDueDate == null && rightDueDate == null) return fleetComparison
                if (leftDueDate == null) return 1
                if (rightDueDate == null) return -1
                return leftDueDate.localeCompare(rightDueDate) * direction || fleetComparison
            }
            if (leftDueDate == null && rightDueDate == null) return fleetComparison
            if (leftDueDate == null) return 1
            if (rightDueDate == null) return -1
            const dueDateComparison = leftDueDate.localeCompare(rightDueDate) * direction
            if (dueDateComparison) return dueDateComparison
            if (leftRemaining == null && rightRemaining == null) return fleetComparison
            if (leftRemaining == null) return 1
            if (rightRemaining == null) return -1
            return (leftRemaining - rightRemaining) * direction || fleetComparison
        })
    }, [equipment, maintenanceByEquipment, ownership, query, siteId, sort, status])
    const visibleIds = new Set(filtered.map((item) => item.gr_equipmentid))
    const allVisibleSelected = filtered.length > 0 && filtered.every((item) => selectedIds.has(item.gr_equipmentid))
    const selected = equipment.filter((item) => selectedIds.has(item.gr_equipmentid))
    const hasActiveFilters = Boolean(query.trim() || siteId !== 'all' || ownership !== 'all' || status !== defaultServicingStatus)
    const pendingLabel = EQUIPMENT_SERVICING_STATUS_OPTIONS.find((option) => option.value === pendingStatus)?.label ?? ''
    const pendingProfileLabel = profileLabel(pendingProfile)

    const toggleVisible = () => {
        setSelectedIds((current) => {
            const next = new Set(current)
            if (allVisibleSelected) visibleIds.forEach((id) => next.delete(id))
            else visibleIds.forEach((id) => next.add(id))
            return next
        })
    }
    const clearFilters = () => {
        setQuery('')
        setSiteId('all')
        setOwnership('all')
        setStatus(defaultServicingStatus)
    }
    const toggleSort = (column: CustomerServicingSort['column']) => {
        setSort((current) => ({
            column,
            direction: current.column === column && current.direction === 'ascending' ? 'descending' : 'ascending',
        }))
    }
    const exportCsv = () => {
        if (!filtered.length) return
        setError('')
        const blob = new Blob([customerServicingCsvText(filtered, maintenanceByEquipment)], { type: 'text/csv;charset=utf-8' })
        const url = URL.createObjectURL(blob)
        const link = document.createElement('a')
        link.href = url
        link.download = customerServicingCsvFilename(customerName, currentNewZealandDateOnly())
        link.click()
        link.remove()
        URL.revokeObjectURL(url)
        setFeedback(`${filtered.length} filtered machine${filtered.length === 1 ? '' : 's'} sent to your browser downloads.`)
    }
    const applyStatus = async () => {
        if (pendingStatus == null || selected.length === 0) return
        setError('')
        try {
            const result = await onUpdateStatuses(selected, pendingStatus)
            const failedIds = new Set(result.failures.map((failure) => failure.equipmentId))
            setSelectedIds(failedIds)
            if (result.failures.length) {
                setError(`${result.succeeded.length} updated; ${result.failures.length} failed. Refresh and retry the remaining machines.`)
            } else {
                setFeedback(`${result.succeeded.length} machine${result.succeeded.length === 1 ? '' : 's'} updated to ${pendingLabel}.`)
                setPendingStatus(null)
            }
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Servicing Status could not be updated.')
        }
    }
    const applyProfile = async () => {
        if (pendingProfile == null || selected.length === 0) return
        setError('')
        try {
            const result = await onUpdateProfiles(selected, pendingProfile)
            const failedIds = new Set(result.failures.map((failure) => failure.equipmentId))
            setSelectedIds(failedIds)
            if (result.failures.length) {
                setError(`${result.succeeded.length} updated; ${result.failures.length} failed. Refresh and retry the remaining machines.`)
            } else {
                setFeedback(`${result.succeeded.length} machine${result.succeeded.length === 1 ? '' : 's'} updated to ${pendingProfileLabel}.`)
                setPendingProfile(null)
            }
        } catch (failure) {
            setError(failure instanceof Error ? failure.message : 'Maintenance Profile could not be updated.')
        }
    }

    return <section className="customer-servicing-panel" role="tabpanel">
        <header>
            <div><span>Customer servicing</span><h3>Equipment servicing</h3><p>Review service timing, then select machines only when you need to make a change.</p></div>
            <div className="customer-servicing-header-actions">
                <strong>{equipment.length} machines</strong>
                <button type="button" disabled={!filtered.length} onClick={exportCsv}>Export filtered CSV</button>
            </div>
        </header>
        <div className="customer-servicing-summary" role="group" aria-label="Filter by servicing status">
            <button
                type="button"
                className={status === 'all' ? 'active' : ''}
                aria-pressed={status === 'all'}
                onClick={() => setStatus('all')}
            ><span>All equipment</span><strong>{equipment.length}</strong></button>
            {EQUIPMENT_SERVICING_STATUS_OPTIONS.map((option) => <button
                type="button"
                key={option.value}
                className={status === `${option.value}` ? 'active' : ''}
                aria-pressed={status === `${option.value}`}
                onClick={() => setStatus(`${option.value}`)}
            ><span>{option.label}</span><strong>{counts[option.value]}</strong></button>)}
        </div>
        <div className="customer-servicing-toolbar">
            <label className="customer-servicing-search">Find equipment<input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search fleet, serial, make or model…" /></label>
            <label>Site<select value={siteId} onChange={(event) => setSiteId(event.target.value)}><option value="all">All sites</option>{sites.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
            <label>Ownership<select value={ownership} onChange={(event) => setOwnership(event.target.value)}><option value="all">All ownership</option><option value="122830001">Liftrucks rental</option><option value="122830000">Customer owned</option><option value="unclassified">Not classified</option></select></label>
            {hasActiveFilters && <button type="button" className="customer-servicing-clear-filters" onClick={clearFilters}>Clear filters</button>}
        </div>
        {canManage && <div className="customer-servicing-actions">
            <div className="customer-servicing-selection">
                <label><input type="checkbox" checked={allVisibleSelected} onChange={toggleVisible} disabled={filtered.length === 0 || isSaving} /> Select all {filtered.length} shown</label>
                <span className={selected.length ? 'has-selection' : ''}>{selected.length} selected</span>
            </div>
            {selected.length === 0
                ? <p className="customer-servicing-action-hint">Select equipment below to make changes.</p>
                : <div className="customer-servicing-action-groups">
                    {canManageProfiles && <div className="customer-servicing-action-group">
                        <label><span>Maintenance profile</span><select value={selectedProfile} disabled={isSaving} onChange={(event) => setSelectedProfile(Number(event.target.value) as MaintenanceProfile)}>{profileOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
                        <button type="button" disabled={isSaving} onClick={() => { setFeedback(''); setError(''); setPendingStatus(null); setPendingProfile(selectedProfile) }}>Apply profile</button>
                    </div>}
                    <div className="customer-servicing-action-group">
                        <label><span>Servicing status</span><select value={selectedStatus} disabled={isSaving} onChange={(event) => setSelectedStatus(Number(event.target.value) as EquipmentServicingStatus)}>{EQUIPMENT_SERVICING_STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
                        <button type="button" className="primary" disabled={isSaving} onClick={() => { setFeedback(''); setError(''); setPendingProfile(null); setPendingStatus(selectedStatus) }}>Apply status</button>
                    </div>
                </div>}
        </div>}
        {feedback && <p className="customer-servicing-feedback" role="status">{feedback}</p>}
        {error && <p className="customer-servicing-feedback error" role="alert">{error}</p>}
        <div className="customer-servicing-table-wrap">
            <table className="customer-servicing-table">
                <thead><tr>{canManage && <th className="select">Select</th>}<th aria-sort={sort.column === 'fleet' ? sort.direction : 'none'}><TableSortButton label="Sort by fleet number" active={sort.column === 'fleet'} direction={sort.column === 'fleet' ? sort.direction : 'ascending'} onClick={() => toggleSort('fleet')}>Fleet number</TableSortButton></th><th>Make / model</th><th>Site</th><th>Ownership</th><th>Service status</th><th>Maintenance profile</th><th className="service-reading-heading">Last known hour meter</th><th className="service-reading-heading">Last service completed</th><th className="service-reading-heading">Next service</th><th className="service-due-heading" aria-sort={sort.column === 'hoursRemaining' || sort.column === 'dueDate' ? sort.direction : 'none'}>
                    <span className="customer-servicing-due-sort" role="group" aria-label="Sort servicing schedule">
                        <span className={sort.column === 'hoursRemaining' ? 'active' : ''}><TableSortButton label="Sort by hours remaining" active={sort.column === 'hoursRemaining'} direction={sort.column === 'hoursRemaining' ? sort.direction : 'ascending'} onClick={() => toggleSort('hoursRemaining')}>Hours remaining</TableSortButton></span>
                        <span className="customer-servicing-due-sort-separator" aria-hidden="true">/</span>
                        <span className={sort.column === 'dueDate' ? 'active' : ''}><TableSortButton label="Sort by due date" active={sort.column === 'dueDate'} direction={sort.column === 'dueDate' ? sort.direction : 'ascending'} onClick={() => toggleSort('dueDate')}>Due date</TableSortButton></span>
                    </span>
                </th><th className="quality"><span className="customer-visually-hidden">Data status</span></th></tr></thead>
                <tbody>{filtered.length === 0 ? <tr><td colSpan={canManage ? 12 : 11}>No equipment matches these filters.</td></tr> : filtered.map((item) => {
                    const maintenance = maintenanceByEquipment.get(item.gr_equipmentid)
                    const plans = maintenance?.plans ?? []
                    const primary = maintenance?.primary ?? null
                    const serviceLabel = primary ? serviceTypeLabel(primary.plan.gr_servicetype) : null
                    const lastCompleted = latestCompletedService(plans)
                    const lastCompletedLabel = lastCompleted ? serviceTypeLabel(lastCompleted.gr_servicetype) : null
                    const meterBasis = resolveCustomerServicingMeterBasis(item.gr_currenthourmeter, plans)
                    const remaining = primary && meterBasis.effectiveHours != null
                        ? calculateHoursRemaining(meterBasis.effectiveHours, primary.plan.gr_nextduehours)
                        : null
                    const dueDate = primary?.suggestedService?.date ?? primary?.plan.gr_nextduedate ?? null
                    const maintenanceStatusClass = primary?.status?.toLowerCase().replace(' ', '-') ?? 'needs-setup'
                    const currentStatus = resolveEquipmentServicingStatus(item.gr_servicingstatus)
                    const statusLabel = compactServicingStatusLabels[currentStatus]
                    const setupIssues = primary ? [] : [
                        'Service scheduling cannot be determined from the available maintenance history.',
                        ...(item.gr_currenthourmeter == null ? ['No hour-meter reading recorded'] : []),
                        ...(!plans.some((plan) => plan.gr_active) ? ['No active maintenance plan configured'] : []),
                    ]
                    const meterIssues = meterBasis.isStale && meterBasis.highestCompletedHours != null
                        ? [`Saved hour meter is below completed-service evidence (${numberFormatter.format(meterBasis.highestCompletedHours)} h)`]
                        : []
                    return <tr className={`customer-service-row status-${maintenanceStatusClass}`} key={item.gr_equipmentid} onDoubleClick={onOpenEquipment ? () => onOpenEquipment(item) : undefined}>
                        {canManage && <td className="select"><input type="checkbox" aria-label={`Select ${item.gr_fleet || 'Equipment'}`} checked={selectedIds.has(item.gr_equipmentid)} disabled={isSaving} onChange={() => setSelectedIds((current) => { const next = new Set(current); if (next.has(item.gr_equipmentid)) next.delete(item.gr_equipmentid); else next.add(item.gr_equipmentid); return next })} /></td>}
                        <td><button type="button" disabled={!onOpenEquipment} onClick={() => onOpenEquipment?.(item)}>{display(item.gr_fleet)}</button><small>{display(item.gr_serial)}</small></td>
                        <td>{display(item.gr_make)}<small>{display(item.gr_model)}</small></td>
                        <td>{display(item.gr_Site?.gr_name)}</td>
                        <td>{getEquipmentOwnershipLabel(item.gr_ownershiptype)}</td>
                        <td><span className={`customer-servicing-status status-${currentStatus}`}>{statusLabel}</span></td>
                        <td>{profileLabel(item.gr_maintenanceprofile)}</td>
                        <td className="customer-service-reading customer-service-meter">
                            <strong>{item.gr_currenthourmeter != null ? `${numberFormatter.format(item.gr_currenthourmeter)} h` : 'Not recorded'}</strong>
                            <small>{item.gr_currenthourmeterrecordeddate ? `Recorded ${formatWofDateOnly(item.gr_currenthourmeterrecordeddate)}` : 'Reading date unavailable'}</small>
                            {meterBasis.isStale && <small className="customer-service-stale-meter">Below completed-service reading</small>}
                        </td>
                        <td className="customer-service-reading customer-service-last">
                            <div className="customer-service-event">
                                <span className="customer-service-type">{lastCompletedLabel ?? 'No completed service'}</span>
                                <div className="customer-service-event-details">
                                    <small className="customer-service-hours">{lastCompleted?.gr_lastcompletedhours != null ? `${numberFormatter.format(lastCompleted.gr_lastcompletedhours)} h` : 'Hours not recorded'}</small>
                                    <small>{lastCompleted?.gr_lastcompleteddate ? `${lastCompleted.lastCompletionAwaitingReview ? 'Reported' : 'Completed'} ${formatWofDateOnly(lastCompleted.gr_lastcompleteddate)}` : 'Completion date unavailable'}</small>
                                    {lastCompleted?.lastCompletionAwaitingReview && <small className="customer-service-awaiting-review">Awaiting office review</small>}
                                </div>
                            </div>
                        </td>
                        <td className="customer-service-reading customer-service-next">
                            <div className="customer-service-event">
                                <span className="customer-service-type">{primary ? serviceLabel : 'Schedule unavailable'}</span>
                                <div className="customer-service-event-details">
                                    <small className="customer-service-hours">{primary?.plan.gr_nextduehours != null ? `At ${numberFormatter.format(primary.plan.gr_nextduehours)} h` : 'Due hours unavailable'}</small>
                                    <small>{dueDate ? `Due ${formatWofDateOnly(dueDate)}` : 'Due date unavailable'}</small>
                                    {primary?.plan.operationalDeferral && <small className="customer-service-deferral">Deferred ×{primary.plan.operationalDeferral.count} from {primary.plan.operationalDeferral.technicalDueHours == null ? 'the technical schedule' : `${numberFormatter.format(primary.plan.operationalDeferral.technicalDueHours)} h`}</small>}
                                </div>
                            </div>
                        </td>
                        <td className="customer-service-due-cell">
                            <div className={`customer-service-due status-${maintenanceStatusClass}`}>
                                <span className={`customer-maintenance-status status-${maintenanceStatusClass}`}>{primary?.status ?? 'Needs setup'}</span>
                                {remaining != null
                                    ? <><strong>{numberFormatter.format(Math.abs(remaining))} h</strong><span>{remaining < 0 ? 'overdue' : 'remaining'}</span></>
                                    : <strong className="customer-service-due-unavailable">Hours unavailable</strong>}
                                <small>{dueDate ? `Due ${formatWofDateOnly(dueDate)}` : 'Due date unavailable'}</small>
                                {meterBasis.isStale && meterBasis.highestCompletedHours != null && <small className="customer-service-meter-basis">Calculated from {numberFormatter.format(meterBasis.highestCompletedHours)} h completed-service reading</small>}
                            </div>
                        </td>
                        <td className="quality"><EquipmentDataQualityIndicator equipment={item} servicePlans={plans} additionalWarnings={[...setupIssues, ...meterIssues]} /></td>
                    </tr>
                })}</tbody>
            </table>
        </div>
        {pendingStatus != null && <EditDrawerConfirmation
            eyebrow="Servicing status"
            title={`${pendingLabel} for ${selected.length} machine${selected.length === 1 ? '' : 's'}?`}
            message={<p>This changes only Servicing Status for the selected {customerName} equipment. Machines without enough history will remain active and show Needs setup.</p>}
            confirmLabel={pendingStatus === EQUIPMENT_SERVICING_STATUSES.ACTIVE ? 'Add to servicing' : `Confirm ${pendingLabel.toLowerCase()}`}
            tone="primary"
            isBusy={isSaving}
            error={error}
            onCancel={() => { if (!isSaving) setPendingStatus(null) }}
            onConfirm={() => { void applyStatus() }}
        />}
        {pendingProfile != null && <EditDrawerConfirmation
            eyebrow="Maintenance profile"
            title={`Set ${pendingProfileLabel} for ${selected.length} machine${selected.length === 1 ? '' : 's'}?`}
            message={<p>This changes the Default Maintenance Profile for the selected {customerName} equipment and refreshes their service-plan due dates. Servicing Status, ownership and maintenance history are unchanged.</p>}
            confirmLabel={`Apply ${pendingProfileLabel}`}
            tone="primary"
            isBusy={isSaving}
            error={error}
            onCancel={() => { if (!isSaving) setPendingProfile(null) }}
            onConfirm={() => { void applyProfile() }}
        />}
    </section>
}
