import { useMemo, useState } from 'react'
import { getJobTypeLabel } from '../jobs/types/jobType.types'
import { canonicalJobStatus, getJobStatusLabel } from '../jobs/types/jobStatus.types'
import type { Mechanic } from '../jobs/types/mechanic.types'
import MechanicDialog from './components/MechanicDialog'
import { useMechanics, useStaffJobs } from './hooks/useMechanics'
import type { MechanicInput } from './services/mechanicsApi'
import './MechanicsScreen.css'
import { getQualificationStatus } from '../wof/utils/wofRules'
import { canBeAssignedJobs, staffDepartmentLabel, staffDirectoryName } from './staffDirectory.ts'

const createdDate = new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' })

function initials(name: string) {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'M'
}

export default function MechanicsScreen() {
    const [selectedId, setSelectedId] = useState('')
    const [search, setSearch] = useState('')
    const [showInactive, setShowInactive] = useState(false)
    const [staffView, setStaffView] = useState<'all' | 'assignable' | 'office'>('all')
    const [jobView, setJobView] = useState<'open' | 'complete' | 'all'>('open')
    const [editingMechanic, setEditingMechanic] = useState<Mechanic | null | undefined>(undefined)
    const [actionError, setActionError] = useState('')
    const {
        mechanics,
        openJobCounts,
        qualifications,
        qualificationTypes,
        isLoading,
        allocationCountsLoading,
        qualificationsLoading,
        qualificationTypesLoading,
        isSaving,
        loadError,
        allocationCountsError,
        qualificationsError,
        qualificationTypesError,
        saveError,
        reload,
        retryQualifications,
        retryQualificationTypes,
        clearSaveError,
        createMechanic,
        updateMechanic,
        setMechanicActive,
        createQualification,
        updateQualification,
        deactivateQualification,
    } = useMechanics({ loadQualificationTypes: Boolean(editingMechanic) })

    const visibleMechanics = useMemo(() => {
        const query = search.trim().toLowerCase()
        return mechanics.filter((mechanic) => {
            if (!showInactive && mechanic.statecode !== 0) return false
            if (staffView === 'assignable' && !canBeAssignedJobs(mechanic)) return false
            if (staffView === 'office' && canBeAssignedJobs(mechanic)) return false
            return !query || [mechanic.gr_name, mechanic.gr_surname, mechanic.gr_greentreeemployeecode, mechanic.gr_phone, mechanic.gr_email, mechanic.gr_camnumber, mechanic.gr_rego, mechanic.gr_region]
                .some((value) => value?.toLowerCase().includes(query))
        })
    }, [mechanics, search, showInactive, staffView])

    const selectedMechanic = mechanics.find((mechanic) => mechanic.gr_mechanicid === selectedId)
        ?? visibleMechanics[0]
    const selectedStaffJobs = useStaffJobs(
        selectedMechanic && canBeAssignedJobs(selectedMechanic) ? selectedMechanic.gr_mechanicid : undefined,
        jobView,
    )
    const selectedJobs = selectedStaffJobs.jobs

    const openJobCount = (mechanicId: string) => openJobCounts[mechanicId.toLowerCase()] ?? 0

    const qualificationsFor = (mechanicId: string) => qualifications.filter((qualification) => qualification.gr_Technician?.gr_mechanicid === mechanicId)
    const validQualificationsFor = (mechanicId: string) => qualificationsFor(mechanicId).filter((qualification) => getQualificationStatus(qualification) === 'valid')

    const saveMechanic = async (input: MechanicInput) => {
        try {
            if (editingMechanic) {
                await updateMechanic(editingMechanic.gr_mechanicid, input)
            } else {
                const created = await createMechanic(input)
                setEditingMechanic(created)
                setSelectedId(created.gr_mechanicid)
                return
            }
            setEditingMechanic(undefined)
        } catch {
            // The hook exposes the Dataverse message in the dialog.
        }
    }

    const toggleActive = async () => {
        if (!selectedMechanic) return
        setActionError('')
        try {
            await setMechanicActive(selectedMechanic.gr_mechanicid, selectedMechanic.statecode !== 0)
        } catch (error) {
            setActionError(error instanceof Error ? error.message : 'The staff status could not be changed.')
        }
    }

    return (
        <div className="mechanics-page">
            <header className="mechanics-page-header">
                <div><span>People</span><h1>Staff</h1></div>
                <button className="mechanic-primary-button" type="button" onClick={() => { clearSaveError(); setEditingMechanic(null) }}>
                    + Add staff member
                </button>
            </header>

            {isLoading ? (
                <section className="mechanics-data-state"><h2>Loading staff</h2><p>Connecting to Dataverse and loading the Staff directory.</p></section>
            ) : loadError ? (
                <section className="mechanics-data-state mechanics-data-error" role="alert">
                    <div><h2>Staff could not be loaded</h2><p>{loadError}</p></div>
                    <button type="button" onClick={() => void reload()}>Try again</button>
                </section>
            ) : (
                <div className="mechanics-workspace">
                    <aside className="mechanics-directory">
                        <div className="mechanics-directory-tools">
                            <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search staff" aria-label="Search staff" />
                            <select value={staffView} onChange={(event) => setStaffView(event.target.value as typeof staffView)} aria-label="Filter staff">
                                <option value="all">All staff</option><option value="assignable">Job assignable</option><option value="office">Office staff</option>
                            </select>
                            <label><input type="checkbox" checked={showInactive} onChange={(event) => setShowInactive(event.target.checked)} /> Show inactive</label>
                        </div>
                        <div className="mechanics-list">
                            {visibleMechanics.map((mechanic) => {
                                const count = openJobCount(mechanic.gr_mechanicid)
                                const selected = mechanic.gr_mechanicid === selectedMechanic?.gr_mechanicid
                                return (
                                    <button
                                        type="button"
                                        className={selected ? 'mechanic-card selected' : 'mechanic-card'}
                                        key={mechanic.gr_mechanicid}
                                        onClick={() => setSelectedId(mechanic.gr_mechanicid)}
                                    >
                                        <span className="mechanic-avatar">{initials(staffDirectoryName(mechanic))}</span>
                                        <span className="mechanic-card-copy">
                                            <strong>{staffDirectoryName(mechanic)}</strong>
                                            <small>{mechanic.statecode !== 0
                                                ? 'Inactive'
                                                : canBeAssignedJobs(mechanic)
                                                    ? allocationCountsLoading
                                                        ? 'Loading open Jobs…'
                                                        : allocationCountsError
                                                            ? 'Open Jobs unavailable'
                                                            : `${count} open ${count === 1 ? 'job' : 'jobs'}`
                                                    : staffDepartmentLabel(mechanic.gr_department)}</small>
                                            {canBeAssignedJobs(mechanic) && validQualificationsFor(mechanic.gr_mechanicid).length > 0 && <span className="mechanic-qualification-summary">{validQualificationsFor(mechanic.gr_mechanicid)[0].gr_QualificationType?.gr_name}{validQualificationsFor(mechanic.gr_mechanicid).length > 1 ? ` +${validQualificationsFor(mechanic.gr_mechanicid).length - 1}` : ''}</span>}
                                        </span>
                                        <span aria-hidden="true">›</span>
                                    </button>
                                )
                            })}
                            {visibleMechanics.length === 0 && <p className="mechanics-list-empty">No staff match these filters.</p>}
                        </div>
                    </aside>

                    <main className="mechanic-detail">
                        {selectedMechanic ? (
                            <>
                                <header className="mechanic-detail-header">
                                    <div className="mechanic-detail-person">
                                        <span className="mechanic-avatar large">{initials(staffDirectoryName(selectedMechanic))}</span>
                                        <div>
                                            <div className="mechanic-name-line">
                                                <h2>{staffDirectoryName(selectedMechanic)}</h2>
                                                <span className={selectedMechanic.statecode === 0 ? 'mechanic-state active' : 'mechanic-state'}>
                                                    {selectedMechanic.statecode === 0 ? 'Active' : 'Inactive'}
                                                </span>
                                            </div>
                                            <p>{staffDepartmentLabel(selectedMechanic.gr_department)} · {selectedMechanic.gr_phone || 'No phone'} · {selectedMechanic.gr_email || 'No email'}</p>
                                            {selectedMechanic.gr_greentreeemployeecode && <p>GreenTree employee code: {selectedMechanic.gr_greentreeemployeecode}</p>}
                                        </div>
                                    </div>
                                    <div className="mechanic-detail-actions">
                                        <button type="button" onClick={() => { clearSaveError(); setEditingMechanic(selectedMechanic) }}>Edit</button>
                                        <button type="button" onClick={() => void toggleActive()} disabled={isSaving}>
                                            {selectedMechanic.statecode === 0 ? 'Deactivate' : 'Activate'}
                                        </button>
                                    </div>
                                </header>

                                {actionError && <p className="mechanic-action-error" role="alert">{actionError}</p>}

                                {canBeAssignedJobs(selectedMechanic) ? <section className="mechanic-jobs-section">
                                    <div className="mechanic-jobs-heading">
                                        <div><span>Work allocation</span><h3>Allocated jobs</h3></div>
                                        <div className="mechanic-job-tabs">
                                            {(['open', 'complete', 'all'] as const).map((view) => (
                                                <button key={view} type="button" className={jobView === view ? 'active' : ''} onClick={() => setJobView(view)}>
                                                    {view === 'open' ? 'Open' : view === 'complete' ? 'Completed' : 'All'}
                                                </button>
                                            ))}
                                        </div>
                                    </div>

                                    <div className="mechanic-jobs-table-shell">
                                        {!selectedStaffJobs.isLoading && !selectedStaffJobs.loadError && <table className="mechanic-jobs-table">
                                            <thead><tr><th>Job</th><th>Status</th><th>Type</th><th>Customer / site</th><th>Equipment</th><th>Description</th><th>Created</th></tr></thead>
                                            <tbody>
                                                {selectedJobs.map((job) => (
                                                    <tr key={job.gr_jobid}>
                                                        <td><strong>{job.gr_jobnumber || 'Unnumbered'}</strong><small>{job.gr_ordernumber ? `Order ${job.gr_ordernumber}` : 'No order number'}</small></td>
                                                        <td><span className={`mechanic-job-status status-${canonicalJobStatus(job.gr_status)}`}>{getJobStatusLabel(job.gr_status)}</span></td>
                                                        <td>{getJobTypeLabel(job.gr_jobtype)}</td>
                                                        <td><strong>{job.gr_Site?.gr_Customer?.gr_name || 'No customer'}</strong><small>{job.gr_Site?.gr_name || 'No site'}</small></td>
                                                        <td><strong>{job.gr_Equipment?.gr_fleet || 'No equipment'}</strong><small>{[job.gr_Equipment?.gr_make, job.gr_Equipment?.gr_model].filter(Boolean).join(' ')}</small></td>
                                                        <td className="mechanic-job-description">{job.gr_description || 'No description'}</td>
                                                        <td>{createdDate.format(new Date(job.createdon))}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>}
                                        {selectedStaffJobs.isLoading ? <div className="mechanic-jobs-empty"><strong>Loading allocated Jobs</strong><span>Only this Staff member’s {jobView === 'all' ? '' : jobView} Jobs are being loaded.</span></div>
                                            : selectedStaffJobs.loadError ? <div className="mechanic-jobs-empty mechanic-jobs-error" role="alert"><strong>Allocated Jobs could not be loaded</strong><span>{selectedStaffJobs.loadError}</span><button type="button" onClick={() => void selectedStaffJobs.refetch()}>Try again</button></div>
                                                : selectedJobs.length === 0 && <div className="mechanic-jobs-empty"><strong>No {jobView === 'all' ? '' : jobView} jobs</strong><span>Jobs assigned to this staff member will appear here.</span></div>}
                                    </div>
                                </section> : <div className="staff-non-assignable"><strong>Office staff member</strong><span>This person can be selected for internal email recipients but is not shown in Job or technician assignment lists.</span></div>}
                            </>
                        ) : (
                            <div className="mechanic-detail-empty"><h2>Select a staff member</h2><p>Their details will appear here.</p></div>
                        )}
                    </main>
                </div>
            )}

            {editingMechanic !== undefined && (
                <MechanicDialog
                    mechanic={editingMechanic}
                    isSaving={isSaving}
                    error={saveError}
                    onClose={() => setEditingMechanic(undefined)}
                    onSave={saveMechanic}
                    qualifications={editingMechanic ? qualificationsFor(editingMechanic.gr_mechanicid) : []}
                    qualificationTypes={qualificationTypes}
                    qualificationsLoading={qualificationsLoading}
                    qualificationTypesLoading={qualificationTypesLoading}
                    qualificationsError={qualificationsError}
                    qualificationTypesError={qualificationTypesError}
                    onRetryQualifications={() => { void retryQualifications() }}
                    onRetryQualificationTypes={() => { void retryQualificationTypes() }}
                    onCreateQualification={createQualification}
                    onUpdateQualification={updateQualification}
                    onDeactivateQualification={deactivateQualification}
                />
            )}
        </div>
    )
}
