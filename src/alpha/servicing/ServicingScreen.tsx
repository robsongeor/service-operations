import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMsal } from '@azure/msal-react'
import { useActiveMsalAccount } from '../../auth/useActiveMsalAccount'
import { acquireDataverseAccessToken } from '../../auth/dataverseAuthentication'
import { getSignedInUserInfo } from '../../auth/signedInUser'
import { isServiceOperationsAdministrator } from '../../auth/adminAuthorization'
import PageHeader from '../shared/page-header/PageHeader'
import EquipmentDrawer from '../equipment/components/EquipmentDrawer'
import EquipmentJobCreateDrawer from '../equipment/components/EquipmentJobCreateDrawer'
import { useEquipmentManager } from '../equipment/hooks/useEquipmentManager'
import { useEquipmentJobHistory } from '../equipment/hooks/useEquipmentJobHistory'
import { currentNewZealandDateOnly } from '../shared/dates/dateOnly'
import { equipmentIdentifierSearchValues } from '../equipment/identifiers/alternateFleetNumbers'
import { SERVICE_TYPE_OPTIONS, type EquipmentServicePlan, type PlannedServiceType } from '../equipment/servicePlans/equipmentServicePlan.types'
import { calculateHoursRemaining } from '../equipment/servicePlans/servicePlanStatus'
import { MAINTENANCE_PROFILES, resolveMaintenanceConfiguration } from '../equipment/servicePlans/maintenanceConfiguration'
import { getEquipmentOwnershipLabel } from '../equipment/types/equipmentOwnership.types'
import { JOB_TYPES } from '../jobs/types/jobType.types'
import { getJobStatusLabel } from '../jobs/types/jobStatus.types'
import type { Equipment } from '../jobs/types/equipment.types'
import { createJobsAtomically } from '../jobs/services/jobsApi'
import { useServiceCoordination } from '../jobs/hooks/useServiceCoordination'
import EditDrawerConfirmation from '../shared/drawer/EditDrawerConfirmation'
import { buildServicingJobInput, buildServicingRegisterRows, servicingRowCanCreateJob, type ServicingRegisterStatus } from './servicingRegister'
import { useServicingJobs } from './useServicingJobs'
import { EQUIPMENT_SERVICING_STATUSES } from '../equipment/types/equipmentServicingStatus'
import GreenTreeMaintenanceHistoryPanel from './GreenTreeMaintenanceHistoryPanel'
import ServiceWorkloadPlanner from './ServiceWorkloadPlanner'
import type { GreenTreeHourMeterFallback, GreenTreeServiceBaselineCandidate, GreenTreeServiceBaselineSelection } from './greenTreeEquipmentHistoryApi'
import { formatWofDateOnly } from '../wof/utils/wofRules'
import './ServicingScreen.css'

type ServicingTab = 'active' | 'due-soon' | 'overdue' | 'in-progress' | 'setup-required' | 'not-active' | 'not-configured'

const tabs: Array<{ value: ServicingTab; label: string }> = [
    { value: 'active', label: 'Active Servicing' },
    { value: 'due-soon', label: 'Due Soon' },
    { value: 'overdue', label: 'Overdue' },
    { value: 'in-progress', label: 'In Progress' },
    { value: 'setup-required', label: 'Setup Required' },
    { value: 'not-active', label: 'Not Active' },
    { value: 'not-configured', label: 'Not Configured' },
]

const STATUS_LABELS: Record<ServicingRegisterStatus, string> = {
    overdue: 'Overdue',
    due: 'Due',
    'due-soon': 'Due Soon',
    'in-progress': 'In Progress',
    ok: 'Current',
    'setup-required': 'Setup Required',
    'not-active': 'Not Active',
    'not-configured': 'Not Configured',
}
const THRESHOLD_STATUS_LABELS = {
    overdue: 'Due or overdue',
    'due-soon': 'Due soon',
    current: 'Current',
    unavailable: 'Not available',
} as const
const SERVICING_STATUS_LABELS = {
    [EQUIPMENT_SERVICING_STATUSES.NOT_CONFIGURED]: 'Unconfigured',
    [EQUIPMENT_SERVICING_STATUSES.ACTIVE]: 'Active',
    [EQUIPMENT_SERVICING_STATUSES.NOT_ACTIVE]: 'Inactive',
} as const
const profileOptions = [
    { value: MAINTENANCE_PROFILES.HIGH_USAGE, label: 'High Usage — half timeframe' },
    { value: MAINTENANCE_PROFILES.STANDARD, label: 'Standard' },
    { value: MAINTENANCE_PROFILES.LOW_USAGE, label: 'Low Usage — double timeframe' },
    { value: MAINTENANCE_PROFILES.CUSTOM, label: 'Custom' },
] as const
const serviceTypeRank = new Map(SERVICE_TYPE_OPTIONS.map((option, index) => [option.value, index]))

function formatDate(value?: string | null) {
    return value ? formatWofDateOnly(value) : '—'
}

function serviceTypeLabel(value?: PlannedServiceType | null) {
    return SERVICE_TYPE_OPTIONS.find((option) => option.value === value)?.label ?? 'Service'
}

function profileLabel(value?: number | null) {
    return profileOptions.find((option) => option.value === (value ?? MAINTENANCE_PROFILES.STANDARD))?.label ?? 'Not set'
}

function latestCompletedService(plans: readonly EquipmentServicePlan[]) {
    return [...plans]
        .filter((plan) => plan.gr_lastcompleteddate || plan.gr_lastcompletedhours != null)
        .sort((left, right) => (right.gr_lastcompleteddate ?? '').localeCompare(left.gr_lastcompleteddate ?? '')
            || (serviceTypeRank.get(right.gr_servicetype) ?? 0) - (serviceTypeRank.get(left.gr_servicetype) ?? 0))[0] ?? null
}

function tabMatches(tab: ServicingTab, row: ReturnType<typeof buildServicingRegisterRows>[number]) {
    if (tab === 'active') return row.servicingStatus === EQUIPMENT_SERVICING_STATUSES.ACTIVE
    if (tab === 'due-soon') return row.status === 'due' || row.status === 'due-soon'
    if (tab === 'setup-required') return row.servicingStatus === EQUIPMENT_SERVICING_STATUSES.ACTIVE && row.setupRequired
    return row.status === tab
}

export default function ServicingScreen() {
    const navigate = useNavigate()
    const { instance } = useMsal()
    const activeAccount = useActiveMsalAccount()
    const coordination = useServiceCoordination()
    const greenTreeMaintenanceToolsAllowed = isServiceOperationsAdministrator(getSignedInUserInfo(activeAccount))
    const equipmentManager = useEquipmentManager({ loadGlobalRelationships: false })
    const servicingJobs = useServicingJobs()
    const [screenView, setScreenView] = useState<'register' | 'planner'>('register')
    const [tab, setTab] = useState<ServicingTab>('active')
    const [search, setSearch] = useState('')
    const [editingEquipment, setEditingEquipment] = useState<Equipment | null>(null)
    const [greenTreeHourMeterFallback, setGreenTreeHourMeterFallback] = useState<GreenTreeHourMeterFallback | null>(null)
    const [greenTreeServiceBaselineSelection, setGreenTreeServiceBaselineSelection] = useState<GreenTreeServiceBaselineSelection | null>(null)
    const [creatingFor, setCreatingFor] = useState<Equipment | null>(null)
    const [createdMessage, setCreatedMessage] = useState('')
    const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
    const [bulkCreateOpen, setBulkCreateOpen] = useState(false)
    const [bulkCreateBusy, setBulkCreateBusy] = useState(false)
    const [bulkCreateError, setBulkCreateError] = useState('')
    const currentEditingEquipment = useMemo(() => editingEquipment
        ? equipmentManager.equipment.find((item) => item.gr_equipmentid === editingEquipment.gr_equipmentid) ?? editingEquipment
        : null, [editingEquipment, equipmentManager.equipment])
    const equipmentJobHistory = useEquipmentJobHistory(currentEditingEquipment?.gr_equipmentid)
    const today = currentNewZealandDateOnly()
    const rows = useMemo(() => buildServicingRegisterRows(
        equipmentManager.equipment,
        equipmentManager.servicePlans,
        servicingJobs.jobs,
        today,
    ), [equipmentManager.equipment, equipmentManager.servicePlans, servicingJobs.jobs, today])
    const counts = useMemo(() => Object.fromEntries(tabs.map((item) => [item.value, rows.filter((row) => tabMatches(item.value, row)).length])) as Record<ServicingTab, number>, [rows])
    const visibleRows = useMemo(() => rows.filter((row) => tabMatches(tab, row)).filter((row) => {
        const query = search.trim().toLowerCase()
        if (!query) return true
        return [
            ...equipmentIdentifierSearchValues(row.equipment),
            row.equipment.gr_make,
            row.equipment.gr_model,
            row.equipment.gr_Site?.gr_Customer?.gr_name,
            row.equipment.gr_Site?.gr_name,
            row.activeJob?.gr_jobnumber,
        ].some((value) => value?.toLowerCase().includes(query))
    }).sort((left, right) => {
        const priority: Record<ServicingRegisterStatus, number> = { overdue: 0, due: 1, 'due-soon': 2, 'in-progress': 3, 'setup-required': 4, ok: 5, 'not-active': 6, 'not-configured': 7 }
        return priority[left.status] - priority[right.status]
            || (left.primary?.suggestedService?.date ?? '9999-12-31').localeCompare(right.primary?.suggestedService?.date ?? '9999-12-31')
            || (left.equipment.gr_fleet || left.equipment.gr_serial || '').localeCompare(right.equipment.gr_fleet || right.equipment.gr_serial || '', undefined, { numeric: true })
    }), [rows, search, tab])
    const visibleSelectableRows = visibleRows.filter(servicingRowCanCreateJob)
    const selectedRows = rows.filter((row) => selectedIds.has(row.equipment.gr_equipmentid) && servicingRowCanCreateJob(row))
    const allVisibleSelected = visibleSelectableRows.length > 0
        && visibleSelectableRows.every((row) => selectedIds.has(row.equipment.gr_equipmentid))
    const branch = coordination.context?.branch
    const loading = equipmentManager.isLoading || servicingJobs.isLoading
    const error = equipmentManager.loadError || servicingJobs.error
    const refresh = async () => {
        await Promise.all([equipmentManager.reload(), servicingJobs.refetch()])
    }
    const openEquipment = (equipment: Equipment) => {
        setGreenTreeHourMeterFallback(null)
        setGreenTreeServiceBaselineSelection(null)
        setEditingEquipment(equipment)
    }
    const applyGreenTreeServiceBaseline = (selection: GreenTreeServiceBaselineCandidate) => {
        setGreenTreeServiceBaselineSelection((current) => ({
            ...selection,
            requestId: (current?.requestId ?? 0) + 1,
        }))
    }
    const toggleVisibleSelection = () => {
        setSelectedIds((current) => {
            const next = new Set(current)
            visibleSelectableRows.forEach((row) => {
                if (allVisibleSelected) next.delete(row.equipment.gr_equipmentid)
                else next.add(row.equipment.gr_equipmentid)
            })
            return next
        })
    }
    const createSelectedServiceJobs = async () => {
        if (!branch || selectedRows.length === 0 || bulkCreateBusy) return
        setBulkCreateBusy(true)
        setBulkCreateError('')
        try {
            const token = await acquireDataverseAccessToken(instance, activeAccount)
            await createJobsAtomically(token, selectedRows.map((row) => buildServicingJobInput(row, branch.value)))
            const count = selectedRows.length
            setSelectedIds(new Set())
            setBulkCreateOpen(false)
            setCreatedMessage(`${count} Service Job${count === 1 ? '' : 's'} created in ${branch.label} Service Coordination. Use Allocate there when permanent Job Numbers are required.`)
            await servicingJobs.refetch()
        } catch (cause) {
            setBulkCreateError(cause instanceof Error ? cause.message : 'The selected Service Jobs could not be created.')
        } finally {
            setBulkCreateBusy(false)
        }
    }

    return <main className="servicing-screen">
        <PageHeader
            eyebrow="Service Operations"
            title="Servicing"
            subtitle="Monitor upcoming equipment maintenance and create the next Service Job from one queue."
            actions={<div className="servicing-header-view-switch" role="tablist" aria-label="Servicing workspace view"><button type="button" role="tab" aria-selected={screenView === 'register'} className={screenView === 'register' ? 'active' : ''} onClick={() => setScreenView('register')}>Servicing register</button><button type="button" role="tab" aria-selected={screenView === 'planner'} className={screenView === 'planner' ? 'active' : ''} onClick={() => setScreenView('planner')}>52-week planner</button></div>}
        />
        {createdMessage && <div className="servicing-success" role="status"><span>{createdMessage}</span><button type="button" onClick={() => navigate('/jobs')}>Open Service Coordination</button></div>}
        {screenView === 'register' && <div className="servicing-controls">
            <div className="servicing-tabs" role="tablist" aria-label="Servicing views">{tabs.map((item) => <button key={item.value} type="button" role="tab" aria-selected={tab === item.value} className={tab === item.value ? 'active' : ''} onClick={() => setTab(item.value)}>{item.label} <span>{counts[item.value]}</span></button>)}</div>
            <div className="servicing-search"><input type="search" aria-label="Search servicing records" placeholder="Search equipment, customer, site or job…" value={search} onChange={(event) => setSearch(event.target.value)} /><button type="button" onClick={() => void refresh()} disabled={loading}>Refresh</button></div>
        </div>}
        {screenView === 'register' && <div className="servicing-bulk-actions" aria-label="Bulk Service Job creation">
            <label><input type="checkbox" checked={allVisibleSelected} disabled={!branch || visibleSelectableRows.length === 0 || bulkCreateBusy} onChange={toggleVisibleSelection} /> Select all shown ready machines</label>
            <span>{selectedRows.length} selected</span>
            <span>{branch ? `Zone: ${branch.label}` : coordination.busy ? 'Loading your Service Coordination zone…' : 'Service Coordination zone unavailable'}</span>
            <button type="button" className="primary" disabled={!branch || selectedRows.length === 0 || selectedRows.length > 500 || bulkCreateBusy} onClick={() => { setBulkCreateError(''); setBulkCreateOpen(true) }}>Create {selectedRows.length || ''} Service Job{selectedRows.length === 1 ? '' : 's'}</button>
        </div>}
        {coordination.contextError && <div className="servicing-state error" role="alert"><p>{coordination.contextError}</p><button type="button" onClick={() => void coordination.reload()}>Try again</button></div>}
        {loading && <div className="servicing-state" role="status">Loading servicing records…</div>}
        {error && <div className="servicing-state error" role="alert"><p>{error}</p><button type="button" onClick={() => void refresh()}>Try again</button></div>}
        {!loading && !error && screenView === 'register' && <div className="servicing-table-wrap"><table className="servicing-register-table"><thead><tr><th className="servicing-select">Select</th><th>Fleet number</th><th>Make / model</th><th>Customer</th><th>Site</th><th>Ownership</th><th>Service status</th><th>Maintenance profile</th><th className="servicing-reading-heading">Last known hour meter</th><th className="servicing-reading-heading">Last service completed</th><th className="servicing-reading-heading">Next service</th><th className="servicing-due-heading">Hours remaining / due date</th><th>Status</th><th>Job</th><th>Action</th></tr></thead><tbody>{visibleRows.map((row) => {
            const equipmentLabel = row.equipment.gr_fleet || row.equipment.gr_serial || 'Unnamed equipment'
            const due = row.primary?.suggestedService
            const dueDate = due?.date ?? row.primary?.plan.gr_nextduedate ?? null
            const missingServiceLabel = row.missingServiceTypes.map(serviceTypeLabel).join(', ')
            const selectable = servicingRowCanCreateJob(row)
            const lastCompleted = latestCompletedService(row.servicePlans)
            const remaining = row.primary && row.currentHours != null
                ? calculateHoursRemaining(row.currentHours, row.primary.plan.gr_nextduehours)
                : null
            return <tr className={`servicing-register-row status-${row.status}`} key={row.equipment.gr_equipmentid}>
                <td className="servicing-select"><input type="checkbox" aria-label={`Select ${equipmentLabel} for Service Job creation`} checked={selectedIds.has(row.equipment.gr_equipmentid) && selectable} disabled={!branch || !selectable || bulkCreateBusy} onChange={() => setSelectedIds((current) => { const next = new Set(current); if (next.has(row.equipment.gr_equipmentid)) next.delete(row.equipment.gr_equipmentid); else next.add(row.equipment.gr_equipmentid); return next })} /></td>
                <td><button type="button" className="servicing-equipment-link" onClick={() => openEquipment(row.equipment)}><strong>{equipmentLabel}</strong><small>{row.equipment.gr_serial || 'No serial recorded'}</small></button></td>
                <td>{row.equipment.gr_make || '—'}<small>{row.equipment.gr_model || '—'}</small></td>
                <td>{row.equipment.gr_Site?.gr_Customer?.gr_name || 'No customer recorded'}</td>
                <td>{row.equipment.gr_Site?.gr_name || 'No site recorded'}</td>
                <td>{getEquipmentOwnershipLabel(row.equipment.gr_ownershiptype)}</td>
                <td><span className={`servicing-participation-status status-${row.servicingStatus}`}>{SERVICING_STATUS_LABELS[row.servicingStatus]}</span></td>
                <td>{profileLabel(row.equipment.gr_maintenanceprofile)}</td>
                <td className="servicing-reading servicing-meter"><strong>{row.currentHours == null ? 'Not recorded' : `${row.currentHours.toLocaleString('en-NZ')} h`}</strong><small>{row.currentHoursDate ? `Recorded ${formatDate(row.currentHoursDate)}` : 'Reading date unavailable'}</small></td>
                <td className="servicing-reading"><div className="servicing-event"><span className="servicing-service-type">{lastCompleted ? serviceTypeLabel(lastCompleted.gr_servicetype) : 'No completed service'}</span><div className="servicing-event-details"><small className="servicing-event-hours">{lastCompleted?.gr_lastcompletedhours != null ? `${lastCompleted.gr_lastcompletedhours.toLocaleString('en-NZ')} h` : 'Hours not recorded'}</small><small>{lastCompleted?.gr_lastcompleteddate ? `${lastCompleted.lastCompletionAwaitingReview ? 'Reported' : 'Completed'} ${formatDate(lastCompleted.gr_lastcompleteddate)}` : 'Completion date unavailable'}</small>{lastCompleted?.lastCompletionAwaitingReview && <small className="servicing-awaiting-review">Awaiting office review</small>}</div></div></td>
                <td className="servicing-reading"><div className="servicing-event"><span className="servicing-service-type">{row.setupRequired ? 'Setup required' : row.primary ? serviceTypeLabel(row.nextServiceType) : 'Schedule unavailable'}</span><div className="servicing-event-details"><small className="servicing-event-hours">{row.primary?.plan.gr_nextduehours != null ? `At ${row.primary.plan.gr_nextduehours.toLocaleString('en-NZ')} h` : 'Due hours unavailable'}</small><small>{dueDate ? `Due ${formatDate(dueDate)}` : 'Due date unavailable'}</small>{row.primary?.plan.operationalDeferral && <small className="servicing-deferral">Deferred ×{row.primary.plan.operationalDeferral.count}</small>}{row.setupRequired && <small className="servicing-deferral">Missing {missingServiceLabel || 'maintenance'} setup</small>}</div></div></td>
                <td className="servicing-due-cell"><div className="servicing-due-summary">{remaining != null ? <><strong>{Math.abs(remaining).toLocaleString('en-NZ')} h</strong><span>{remaining <= 0 ? 'overdue' : 'remaining'}</span></> : <strong className="servicing-due-unavailable">Hours unavailable</strong>}<small>{dueDate ? `Due ${formatDate(dueDate)}` : 'Due date unavailable'}</small></div></td>
                <td>{row.primary && row.status !== 'setup-required'
                    ? <div className="servicing-threshold-statuses" aria-label={`${serviceTypeLabel(row.nextServiceType)} threshold status`}>
                        <span className={`servicing-threshold-status ${row.hoursStatus}`} title={`Hours: ${THRESHOLD_STATUS_LABELS[row.hoursStatus]}`}>Hours</span>
                        <span className={`servicing-threshold-status ${row.dateStatus}`} title={`Date: ${THRESHOLD_STATUS_LABELS[row.dateStatus]}`}>Date</span>
                    </div>
                    : <span className={`servicing-status ${row.status}`}>{STATUS_LABELS[row.status]}</span>}
                    <small>{row.primary
                        ? `${row.primary.plan.operationalDeferral ? `Deferred ×${row.primary.plan.operationalDeferral.count} · ` : ''}${STATUS_LABELS[row.status]}${due?.basis ? ` · ${due.basis === 'hours' ? 'Projected from usage' : due.basis === 'both' ? 'Calendar and usage' : 'Calendar schedule'}` : ''}`
                        : row.status === 'setup-required' ? 'Maintenance setup required' : STATUS_LABELS[row.status]}</small></td>
                <td><strong>{row.activeJob?.gr_jobnumber || 'No active Job'}</strong><small>{row.activeJob ? getJobStatusLabel(row.activeJob.gr_status) : '—'}</small></td>
                <td>{row.activeJob
                    ? <button type="button" className="servicing-row-action" onClick={() => navigate(`/jobs?jobId=${encodeURIComponent(row.activeJob!.gr_jobid)}`)}>Open Job</button>
                    : row.setupRequired
                        ? <button type="button" className="servicing-row-action subtle" onClick={() => openEquipment(row.equipment)}>Configure</button>
                        : row.createServiceType
                        ? <button type="button" className="servicing-row-action primary" disabled={!branch} title={branch ? `Create in ${branch.label} Service Coordination` : 'Your Service Coordination zone must be loaded first.'} onClick={() => { setCreatedMessage(''); setCreatingFor(row.equipment) }}>Create {serviceTypeLabel(row.createServiceType)} Job</button>
                        : <button type="button" className="servicing-row-action subtle" onClick={() => openEquipment(row.equipment)}>Configure</button>}</td>
            </tr>
        })}{visibleRows.length === 0 && <tr><td colSpan={15} className="servicing-empty">No servicing records match this view.</td></tr>}</tbody></table></div>}
        {!loading && !error && screenView === 'planner' && <ServiceWorkloadPlanner rows={rows} />}
        {currentEditingEquipment && <EquipmentDrawer
            mode="edit"
            initialTab="maintenance"
            maintenanceWorkspace={greenTreeMaintenanceToolsAllowed}
            historicalHourMeterFallback={greenTreeHourMeterFallback}
            historicalServiceBaselineSelection={greenTreeServiceBaselineSelection}
            maintenanceSupplement={greenTreeMaintenanceToolsAllowed
                ? <GreenTreeMaintenanceHistoryPanel equipmentCode={currentEditingEquipment.gr_fleet || ''} serviceTypes={resolveMaintenanceConfiguration(currentEditingEquipment).activeServiceTypes} onLatestHourMeter={setGreenTreeHourMeterFallback} onApplyServiceBaseline={applyGreenTreeServiceBaseline} />
                : undefined}
            equipment={currentEditingEquipment}
            equipmentList={equipmentManager.equipment}
            onLoadServicePlans={equipmentManager.loadEquipmentServicePlans}
            customers={currentEditingEquipment.gr_Site?.gr_Customer ? [currentEditingEquipment.gr_Site.gr_Customer] : []}
            sites={currentEditingEquipment.gr_Site ? [{ ...currentEditingEquipment.gr_Site, gr_address: currentEditingEquipment.gr_Site.gr_address ?? '' }] : []}
            jobs={equipmentJobHistory.jobs}
            isSaving={equipmentManager.isSaving}
            saveError={equipmentManager.saveError}
            isJobHistoryLoading={equipmentJobHistory.isLoading}
            jobHistoryError={equipmentJobHistory.error}
            onRetryJobHistory={() => { void equipmentJobHistory.refetch().catch(() => undefined) }}
            onSearchCustomers={equipmentManager.searchEquipmentCustomers}
            onLoadCustomerSites={equipmentManager.loadEquipmentCustomerSites}
            onClose={() => { setGreenTreeHourMeterFallback(null); setGreenTreeServiceBaselineSelection(null); setEditingEquipment(null) }}
            onCreateCustomer={equipmentManager.createCustomer}
            onCreateSite={equipmentManager.createSite}
            onSave={async (input, resolvedSite) => {
                const updated = await equipmentManager.updateEquipment(currentEditingEquipment, input, resolvedSite)
                setEditingEquipment(updated)
            }}
            onSaveMaintenanceHistory={async (plans, input) => {
                const updated = await equipmentManager.saveEquipmentMaintenanceHistory(currentEditingEquipment, plans, input)
                setEditingEquipment(updated.equipment)
            }}
            onCreateJob={(record) => {
                setEditingEquipment(null)
                setCreatingFor(record)
            }}
            onOpenJob={(job) => navigate(`/jobs?jobId=${encodeURIComponent(job.gr_jobid)}`)}
            onDelete={async () => {
                await equipmentManager.deleteEquipment(currentEditingEquipment.gr_equipmentid)
                setEditingEquipment(null)
            }}
        />}
        {creatingFor && branch && (() => {
            const row = rows.find((candidate) => candidate.equipment.gr_equipmentid === creatingFor.gr_equipmentid)
            const serviceType = row?.createServiceType
            return <EquipmentJobCreateDrawer equipment={creatingFor} jobCreationContext={{ coordinatorManaged: true, operatingBranch: branch.value }} initialValues={{ jobType: JOB_TYPES.SERVICE, serviceType: serviceType ?? undefined, description: `${serviceTypeLabel(serviceType ?? null)} – ${creatingFor.gr_fleet || creatingFor.gr_serial || 'Equipment'}` }} onClose={() => setCreatingFor(null)} onCreated={async () => { setCreatedMessage(`Service Job created for ${creatingFor.gr_fleet || creatingFor.gr_serial || 'Equipment'} in ${branch.label} Service Coordination.`); await servicingJobs.refetch() }} />
        })()}
        {bulkCreateOpen && branch && <EditDrawerConfirmation
            eyebrow="Bulk Service Jobs"
            title={`Create ${selectedRows.length} Service Job${selectedRows.length === 1 ? '' : 's'} in ${branch.label}?`}
            message={<p>The selected machines will be created together as unnumbered Staging Service Jobs in {branch.label} Service Coordination. Their recommended A/B/C types are retained. Permanent numbers can then be allocated from the Service tab; if any creation fails, none are created.</p>}
            confirmLabel={`Create ${selectedRows.length} Job${selectedRows.length === 1 ? '' : 's'}`}
            tone="primary"
            isBusy={bulkCreateBusy}
            error={bulkCreateError}
            onCancel={() => { if (!bulkCreateBusy) setBulkCreateOpen(false) }}
            onConfirm={() => { void createSelectedServiceJobs() }}
        />}
    </main>
}
