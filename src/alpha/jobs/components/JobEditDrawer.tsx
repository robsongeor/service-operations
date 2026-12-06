import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Job } from '../types/job.types'
import type { Mechanic } from '../types/mechanic.types'
import type { Equipment } from '../types/equipment.types'
import type { Site } from '../types/site.types'
import type { Customer } from '../types/customer.types'
import type { SiteContact } from '../types/siteContact.types'
import { JOB_TYPES, JOB_TYPE_OPTIONS, STANDARD_JOB_TYPE_OPTIONS, jobRequiresMaintenance } from '../types/jobType.types'
import type { JobSaveInput } from '../types/jobSave.types'
import { useJobEditor } from '../hooks/useJobEditor'
import JobCoreFields from './JobCoreFields'
import JobRelationshipFields, { type JobRelationshipLookupProps } from './JobRelationshipFields'
import JobScheduleFields from './JobScheduleFields'
import { canonicalJobStatus, JOB_STATUSES } from '../types/jobStatus.types'
import JobDrawerShell from './JobDrawerShell'
import JobQuotesSection from './JobQuotesSection'
import JobCardFields from './JobCardFields'
import EditDrawerConfirmation from '../../shared/drawer/EditDrawerConfirmation'
import './JobDrawer.css'
import './JobIntakeFields.css'
import type {
    JobScheduleOption,
    JobScheduleOptionInput,
} from '../types/jobSchedule.types'
import type { Quote } from '../../quotes/types/quote.types'
import type { JobCardStatus } from '../types/jobCardStatus.types'
import type { JobAssignment, JobAssignmentInput } from '../types/jobAssignment.types'
import { SERVICE_TYPES, type EquipmentServicePlan } from '../../equipment/servicePlans/equipmentServicePlan.types'
import JobMaintenanceSummary from './JobMaintenanceSummary'
import { isServiceTypeEnabled } from '../../equipment/servicePlans/maintenanceConfiguration'
import { HOUR_METER_READING_TYPES } from '../../equipment/hourMeter/hourMeterReading.types'
import { JOB_CARD_STATUSES, getJobCardStatus } from '../types/jobCardStatus.types'
import { JOB_NUMBER_REQUIRED_EMAIL_MESSAGE, jobHasEmailableJobNumber } from '../services/jobEmailRules'
import { OFFICE_ACTIONS, type JobOfficeUpdate } from '../types/officeAction.types'
import JobOfficeFields from './JobOfficeFields'
import { jobHasActiveSubmissionLink } from '../services/jobSubmissionLinkApi'
import { ConfirmedDeliveryStatusError, type JobCardDetails } from '../services/jobsApi'
import { useOperationalQuery } from '../../shared/data/useOperationalQuery'
import {
    focusedJobAssignmentsQueryKey,
    focusedJobCardMetadataQueryKey,
    focusedJobCoreQueryKey,
    focusedJobQuotesQueryKey,
} from '../../shared/data/operationalCollectionKeys'
import { usesAzureJobCards } from '../types/jobCardWorkflow'
import { jobEmailSendingAllowedForHostname, LOCAL_JOB_EMAIL_DISABLED_MESSAGE } from '../services/jobEmail'
import { hasAllocatedJobNumber } from '../domain/jobNumberPolicy'
import { UNIFIED_JOB_WALKTHROUGH } from '../domain/unifiedJobWorkflow'

type ProgressiveLoadStatus = 'idle' | 'loading' | 'ready' | 'error'

const FOCUSED_JOB_STALE_TIME_MS = 15_000
const FOCUSED_JOB_CACHE_TIME_MS = 2 * 60_000
const JOB_CARD_METADATA_STALE_TIME_MS = 30_000
const JOB_CARD_METADATA_CACHE_TIME_MS = 60_000
const JOB_COLLABORATION_STALE_TIME_MS = 15_000
const JOB_COLLABORATION_CACHE_TIME_MS = 60_000

function createJobEditorDraft(job: Job) {
    return {
        jobNumber: job.gr_jobnumber ?? '',
        orderNumber: job.gr_ordernumber ?? '',
        description: job.gr_description ?? '',
        jobType: job.gr_jobtype ?? '' as const,
        mechanicId: job.gr_Mechanic?.gr_mechanicid ?? '',
        externalSupplierDetails: job.gr_externalsupplierdetails ?? '',
        externalSupplierSelected: Boolean(job.gr_externalsupplierdetails),
        status: canonicalJobStatus(job.gr_status),
        equipmentId: job.gr_Equipment?.gr_equipmentid ?? '',
        customerId: job.gr_Site?.gr_Customer?.gr_customerid ?? '',
        siteId: job.gr_Site?.gr_siteid ?? '',
        contactId: job.gr_Contact?.gr_contactid ?? '',
        serviceType: jobRequiresMaintenance(job.gr_jobtype)
            ? job.gr_servicetype ?? SERVICE_TYPES.NONE
            : SERVICE_TYPES.NONE,
    }
}

type Props = JobRelationshipLookupProps & {
    job: Job
    mechanics: Mechanic[]
    equipmentList: Equipment[]
    sites: Site[]
    customers: Customer[]
    siteContacts: SiteContact[]
    scheduleOptions: JobScheduleOption[]
    quotes?: Quote[]
    assignments?: JobAssignment[]
    servicePlans: EquipmentServicePlan[]
    onCreateCustomer: (customer: { name: string }) => Promise<string>
    onCreateSite: (site: {
        customerId: string
        name: string
        address?: string
    }) => Promise<string>
    onCreateContact: (contact: {
        siteId: string
        name: string
        phone?: string
        email?: string
    }) => Promise<string>
    onCreateEquipment: (equipment: {
        fleet: string
        alternateFleet?: string
        serial: string
        make?: string
        model?: string
    }) => Promise<string>
    onSave: (jobId: string, job: JobSaveInput) => Promise<boolean | void>
    onDelete: (jobId: string) => Promise<void>
    onCreateScheduleOption: (option: JobScheduleOptionInput) => Promise<void>
    onUpdateScheduleOption: (
        optionId: string,
        option: JobScheduleOptionInput,
    ) => Promise<void>
    onDeleteScheduleOption: (optionId: string) => Promise<void>
    onCreateQuote: (jobId: string) => void
    onOpenQuote: (quoteId: string) => void
    onJobCardStatusChange: (jobId: string, status: JobCardStatus) => Promise<void>
    onCreateAssignment: (assignment: JobAssignmentInput) => Promise<void>
    onSendPrimary: (job: Job) => Promise<void>
    onSendAssignment: (job: Job, assignment: JobAssignment) => Promise<void>
    onRetryConfirmedDeliveryStatus?: (jobId: string) => Promise<void>
    onDeleteAssignment: (assignmentId: string) => Promise<void>
    officeUpdates?: JobOfficeUpdate[]
    onCreateOfficeUpdate?: (input: { jobId: string; jobNumber?: string | null; text: string }) => Promise<JobOfficeUpdate>
    onSaveOfficeAttention?: (jobId: string, officeAttentionRequired: boolean) => Promise<void>
    referenceDataStatus?: ProgressiveLoadStatus
    referenceDataError?: string
    onPrepareReferenceData?: () => Promise<unknown>
    onLoadJobQuotes?: (jobId: string, signal?: AbortSignal) => Promise<Quote[]>
    onLoadJobAssignments?: (jobId: string, signal?: AbortSignal) => Promise<JobAssignment[]>
    onRefreshJob?: (jobId: string, signal?: AbortSignal) => Promise<Job | undefined>
    onLoadJobCardDetails?: (jobId: string, signal?: AbortSignal) => Promise<JobCardDetails>
    onLoadJobPhoto?: (photoId: string, signal?: AbortSignal) => Promise<string>
    initialTab?: 'details' | 'office' | 'scheduling' | 'jobcard' | 'quotes'
    correctionsOnly?: boolean
    jobBookLabel?: string
    canCorrectMechanic?: boolean
    allowCorrectionMasterCreation?: boolean
    allowCorrectionContactCreation?: boolean
    saveBlockedReason?: string
    onReloadCorrections?: () => void
    watched?: boolean
    onToggleWatch?: () => Promise<void>
    onClose: () => void
}

export default function JobEditDrawer({
    job: initialJob,
    mechanics,
    equipmentList,
    sites,
    customers,
    siteContacts,
    scheduleOptions,
    quotes = [],
    assignments = [],
    servicePlans,
    onCreateCustomer,
    onCreateSite,
    onCreateContact,
    onCreateEquipment,
    onSearchEquipment,
    onSearchCustomers,
    onLoadCustomerSites,
    onLoadSiteContacts,
    onLoadEquipment,
    onLoadEquipmentServicePlans,
    onSave,
    onDelete,
    onCreateScheduleOption,
    onUpdateScheduleOption,
    onDeleteScheduleOption,
    onCreateQuote,
    onOpenQuote,
    onJobCardStatusChange,
    onCreateAssignment,
    onSendPrimary,
    onSendAssignment,
    onRetryConfirmedDeliveryStatus = async () => { throw new Error('Retry status update is unavailable in this view. Refresh the Job and update it from Service Coordination; do not resend the email.') },
    onDeleteAssignment,
    officeUpdates = [],
    onCreateOfficeUpdate = async () => { throw new Error('Office updates are unavailable in this view.') },
    onSaveOfficeAttention = async () => { throw new Error('Office attention is unavailable in this view.') },
    referenceDataStatus = 'ready',
    referenceDataError = '',
    onPrepareReferenceData,
    onLoadJobQuotes,
    onLoadJobAssignments,
    onRefreshJob,
    onLoadJobCardDetails,
    onLoadJobPhoto,
    initialTab = 'details',
    correctionsOnly = false,
    jobBookLabel = 'Auckland',
    canCorrectMechanic = false,
    allowCorrectionMasterCreation = false,
    allowCorrectionContactCreation = false,
    saveBlockedReason = '',
    onReloadCorrections,
    watched = false,
    onToggleWatch,
    onClose,
}: Props) {
    const [job, setJob] = useState(initialJob)
    const editor = useJobEditor({
        initialDraft: createJobEditorDraft(initialJob),
        initialCustomerSearch: job.gr_Site?.gr_Customer?.gr_name ?? '',
        customers,
        sites,
        siteContacts,
    })
    const { draft, setDraft, resetDraft } = editor
    const [isSaving, setIsSaving] = useState(false)
    const [locationPending, setLocationPending] = useState(false)
    const [locationSaving, setLocationSaving] = useState(false)
    const [saveError, setSaveError] = useState('')
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
    const [isDeleting, setIsDeleting] = useState(false)
    const [deleteError, setDeleteError] = useState('')
    const [isEmailing, setIsEmailing] = useState(false)
    const [dispatchStatusRecoveryRequired, setDispatchStatusRecoveryRequired] = useState(false)
    const [isRecoveringDispatchStatus, setIsRecoveringDispatchStatus] = useState(false)
    const [isUpdatingWatch, setIsUpdatingWatch] = useState(false)
    const [showEmailLinkConfirm, setShowEmailLinkConfirm] = useState(false)
    const [activeTab, setActiveTab] = useState<'details' | 'office' | 'scheduling' | 'jobcard' | 'quotes'>(correctionsOnly ? 'details' : initialTab)
    const [officeAction, setOfficeAction] = useState(job.gr_currentofficeaction ?? OFFICE_ACTIONS.NONE)
    const [officeActionOwner, setOfficeActionOwner] = useState(job.gr_officeactionowner ?? '')
    const [officeAttentionRequired, setOfficeAttentionRequired] = useState(job.gr_officeattentionrequired === true)
    const normalizedJobId = initialJob.gr_jobid.toLowerCase()
    const focusedJobKey = useMemo(() => focusedJobCoreQueryKey(normalizedJobId), [normalizedJobId])
    const focusedJobLoader = useCallback(async ({ signal }: { signal: AbortSignal }) => {
        if (!onRefreshJob) return initialJob
        const refreshed = await onRefreshJob(normalizedJobId, signal)
        if (!refreshed) throw new Error('The Job could not be found in Dataverse.')
        return refreshed
    }, [initialJob, normalizedJobId, onRefreshJob])
    const focusedJobQuery = useOperationalQuery<Job>({
        key: focusedJobKey,
        enabled: Boolean(onRefreshJob),
        queryFn: focusedJobLoader,
        staleTimeMs: FOCUSED_JOB_STALE_TIME_MS,
        cacheTimeMs: FOCUSED_JOB_CACHE_TIME_MS,
    })
    const coreStatus: ProgressiveLoadStatus = !onRefreshJob
        ? 'ready'
        : focusedJobQuery.status === 'error' || focusedJobQuery.status === 'stale'
            ? 'error'
            : focusedJobQuery.status === 'fresh'
                ? 'ready'
                : 'loading'
    const coreError = focusedJobQuery.error?.message ?? ''

    const jobCardMetadataKey = useMemo(() => focusedJobCardMetadataQueryKey(normalizedJobId), [normalizedJobId])
    const jobCardMetadataLoader = useCallback(async ({ signal }: { signal: AbortSignal }) => {
        if (!onLoadJobCardDetails) return {} as JobCardDetails
        return onLoadJobCardDetails(normalizedJobId, signal)
    }, [normalizedJobId, onLoadJobCardDetails])
    const jobCardMetadataQuery = useOperationalQuery<JobCardDetails>({
        key: jobCardMetadataKey,
        enabled: activeTab === 'jobcard' && Boolean(onLoadJobCardDetails),
        queryFn: jobCardMetadataLoader,
        staleTimeMs: JOB_CARD_METADATA_STALE_TIME_MS,
        cacheTimeMs: JOB_CARD_METADATA_CACHE_TIME_MS,
    })
    const jobCardStatusLoad: ProgressiveLoadStatus = !onLoadJobCardDetails
        ? 'ready'
        : jobCardMetadataQuery.status === 'error' || jobCardMetadataQuery.status === 'stale'
            ? 'error'
            : jobCardMetadataQuery.status === 'fresh'
                ? 'ready'
                : activeTab === 'jobcard' ? 'loading' : 'idle'
    const jobCardError = jobCardMetadataQuery.error?.message ?? ''
    const jobCardDetails = jobCardMetadataQuery.data ?? null
    const jobQuotesKey = useMemo(() => focusedJobQuotesQueryKey(normalizedJobId), [normalizedJobId])
    const jobQuotesLoader = useCallback(async ({ signal }: { signal: AbortSignal }) => {
        if (!onLoadJobQuotes) return quotes
        return onLoadJobQuotes(normalizedJobId, signal)
    }, [normalizedJobId, onLoadJobQuotes, quotes])
    const jobQuotesQuery = useOperationalQuery<Quote[]>({
        key: jobQuotesKey,
        enabled: activeTab === 'quotes' && Boolean(onLoadJobQuotes),
        queryFn: jobQuotesLoader,
        staleTimeMs: JOB_COLLABORATION_STALE_TIME_MS,
        cacheTimeMs: JOB_COLLABORATION_CACHE_TIME_MS,
    })
    const jobQuotesStatus: ProgressiveLoadStatus = !onLoadJobQuotes
        ? 'ready'
        : jobQuotesQuery.status === 'error' || jobQuotesQuery.status === 'stale'
            ? 'error'
            : jobQuotesQuery.status === 'fresh'
                ? 'ready'
                : activeTab === 'quotes' ? 'loading' : 'idle'
    const focusedQuotes = onLoadJobQuotes ? jobQuotesQuery.data ?? [] : quotes
    const jobQuotesError = jobQuotesQuery.error?.message ?? ''

    const jobAssignmentsKey = useMemo(() => focusedJobAssignmentsQueryKey(normalizedJobId), [normalizedJobId])
    const jobAssignmentsLoader = useCallback(async ({ signal }: { signal: AbortSignal }) => {
        if (!onLoadJobAssignments) return assignments
        return onLoadJobAssignments(normalizedJobId, signal)
    }, [assignments, normalizedJobId, onLoadJobAssignments])
    const jobAssignmentsQuery = useOperationalQuery<JobAssignment[]>({
        key: jobAssignmentsKey,
        enabled: activeTab === 'jobcard' && Boolean(onLoadJobAssignments),
        queryFn: jobAssignmentsLoader,
        staleTimeMs: JOB_COLLABORATION_STALE_TIME_MS,
        cacheTimeMs: JOB_COLLABORATION_CACHE_TIME_MS,
    })
    const jobAssignmentsStatus: ProgressiveLoadStatus = !onLoadJobAssignments
        ? 'ready'
        : jobAssignmentsQuery.status === 'error' || jobAssignmentsQuery.status === 'stale'
            ? 'error'
            : jobAssignmentsQuery.status === 'fresh'
                ? 'ready'
                : activeTab === 'jobcard' ? 'loading' : 'idle'
    const focusedAssignments = onLoadJobAssignments ? jobAssignmentsQuery.data ?? [] : assignments
    const jobAssignmentsError = jobAssignmentsQuery.error?.message ?? ''
    const referenceDataReady = referenceDataStatus === 'ready'
    const editorReady = coreStatus === 'ready' && referenceDataReady

    const createAssignmentAndRefresh = useCallback(async (input: JobAssignmentInput) => {
        await onCreateAssignment(input)
        if (onLoadJobAssignments) await jobAssignmentsQuery.refetch()
    }, [jobAssignmentsQuery, onCreateAssignment, onLoadJobAssignments])

    const sendAssignmentAndRefresh = useCallback(async (currentJob: Job, assignment: JobAssignment) => {
        await onSendAssignment(currentJob, assignment)
        if (onLoadJobAssignments) await jobAssignmentsQuery.refetch()
    }, [jobAssignmentsQuery, onLoadJobAssignments, onSendAssignment])

    const deleteAssignmentAndRefresh = useCallback(async (assignmentId: string) => {
        await onDeleteAssignment(assignmentId)
        if (onLoadJobAssignments) await jobAssignmentsQuery.refetch()
    }, [jobAssignmentsQuery, onDeleteAssignment, onLoadJobAssignments])

    useEffect(() => {
        if (!onPrepareReferenceData) return
        void onPrepareReferenceData().catch(() => undefined)
    }, [onPrepareReferenceData])

    useEffect(() => {
        const current = focusedJobQuery.data
        if (!current) return
        let cancelled = false
        void Promise.resolve().then(() => {
            if (cancelled) return
            setJob(current)
            resetDraft(createJobEditorDraft(current), current.gr_Site?.gr_Customer?.gr_name ?? '')
            setOfficeAction(current.gr_currentofficeaction ?? OFFICE_ACTIONS.NONE)
            setOfficeActionOwner(current.gr_officeactionowner ?? '')
            setOfficeAttentionRequired(current.gr_officeattentionrequired === true)
        })
        return () => { cancelled = true }
    }, [focusedJobQuery.data, resetDraft])
    const jobScheduleCount = scheduleOptions.filter(
        (option) => option._gr_job_value?.toLowerCase() === job.gr_jobid.toLowerCase(),
    ).length
    const jobCardStatus = getJobCardStatus(job.gr_jobcardstatus)
    const azureJobCards = usesAzureJobCards(job)
    const localSendingDisabled = !jobEmailSendingAllowedForHostname(window.location.hostname)
    const hasJobNumber = jobHasEmailableJobNumber(job)
    const emailLabel = azureJobCards ? isEmailing ? 'Sending...' : 'Email Job Card' : jobCardStatus === JOB_CARD_STATUSES.NOT_SENT
        ? isEmailing ? 'Sending...' : 'Email'
        : jobCardStatus === JOB_CARD_STATUSES.SENT
            ? '✓ Sent'
            : jobCardStatus === JOB_CARD_STATUSES.SUBMITTED
                ? 'Submitted'
                : 'Closed'
    const emailTitle = localSendingDisabled ? LOCAL_JOB_EMAIL_DISABLED_MESSAGE : !hasJobNumber
        ? JOB_NUMBER_REQUIRED_EMAIL_MESSAGE
        : job.gr_externalsupplierdetails
            ? 'Other suppliers are recorded manually and do not receive technician Job Cards from this app.'
        : !job.gr_Mechanic
            ? 'Assign a technician before emailing this job.'
            : azureJobCards || jobCardStatus === JOB_CARD_STATUSES.NOT_SENT
                ? `Email job to ${job.gr_Mechanic.gr_name}`
                : 'Job card has already been emailed.'
    const canEmailJob = !localSendingDisabled && hasJobNumber && !job.gr_externalsupplierdetails && Boolean(job.gr_Mechanic) && (azureJobCards || jobCardStatus === JOB_CARD_STATUSES.NOT_SENT)

    const saveChanges = async () => {
        if (locationPending || locationSaving || isSaving) return
        if (saveBlockedReason) return
        if (!editorReady) {
            setSaveError('Wait for the latest Job details and editor choices to finish loading before saving.')
            return
        }
        if (!draft.jobType) {
            setSaveError('Select a job type before saving.')
            return
        }
        const serviceType = jobRequiresMaintenance(draft.jobType) ? draft.serviceType : SERVICE_TYPES.NONE
        if (jobRequiresMaintenance(draft.jobType) && serviceType === SERVICE_TYPES.NONE) {
            setSaveError('Select a service type before saving a Service Job.')
            return
        }
        if (!draft.description.trim()) {
            setSaveError('Enter a job description before saving.')
            return
        }
        if (draft.externalSupplierSelected && !draft.externalSupplierDetails.trim()) {
            setSaveError('Enter the other supplier details before saving.')
            return
        }

        if (draft.customerId && !draft.siteId) {
            setSaveError('Select a site for the chosen customer before saving.')
            return
        }
        const selectedEquipment = equipmentList.find((item) => item.gr_equipmentid === draft.equipmentId)
        const historicalServiceSelection = serviceType === job.gr_servicetype
            && draft.equipmentId === job.gr_Equipment?.gr_equipmentid
        if (!correctionsOnly && jobRequiresMaintenance(draft.jobType) && serviceType !== SERVICE_TYPES.NONE
            && !historicalServiceSelection && !isServiceTypeEnabled(selectedEquipment, serviceType)) {
            return setSaveError('The selected Service Type is not active for this Equipment programme.')
        }
        if (!correctionsOnly && draft.status === 122830003 && jobRequiresMaintenance(draft.jobType)) {
            if (!draft.equipmentId) return setSaveError('Select equipment before completing a service job.')
            if (serviceType === SERVICE_TYPES.NONE) return setSaveError('Select a service type before completing a service job.')
        }

        try {
            setIsSaving(true)
            setSaveError('')
            const saved = await onSave(job.gr_jobid, {
                jobNumber: draft.jobNumber.trim(),
                orderNumber: draft.orderNumber.trim(),
                description: draft.description.trim(),
                jobType: draft.jobType,
                status: draft.status,
                equipmentId: draft.equipmentId,
                mechanicId: draft.mechanicId,
                externalSupplierDetails: draft.externalSupplierSelected ? draft.externalSupplierDetails.trim() : '',
                siteId: draft.siteId,
                customerId: draft.customerId,
                contactId: draft.contactId,
                serviceType,
                hourMeter: job.gr_hourmeter ?? undefined,
                currentOfficeAction: officeAction,
                officeActionOwner: officeActionOwner.trim(),
                officeAttentionRequired,
            })
            if (saved !== false) onClose()
        } catch (error) {
            console.error(error)
            setSaveError(correctionsOnly && error instanceof Error ? error.message : 'Changes could not be saved. Please try again.')
        } finally {
            setIsSaving(false)
        }
    }

    const deleteJob = async () => {
        if (correctionsOnly || hasAllocatedJobNumber(job)) return
        try {
            setIsDeleting(true)
            setDeleteError('')
            await onDelete(job.gr_jobid)
            setShowDeleteConfirm(false)
            onClose()
        } catch (error) {
            console.error(error)
            setDeleteError(error instanceof Error ? error.message : 'The job could not be deleted. Please try again.')
        } finally {
            setIsDeleting(false)
        }
    }

    const emailJob = async (confirmedReplacement = false) => {
        if (correctionsOnly) return
        if (!hasJobNumber) {
            setSaveError(JOB_NUMBER_REQUIRED_EMAIL_MESSAGE)
            return
        }
        if (!job.gr_Mechanic) {
            setSaveError('Assign a technician before emailing this job.')
            return
        }
        if (!azureJobCards && !confirmedReplacement && jobHasActiveSubmissionLink(job)) {
            setShowEmailLinkConfirm(true)
            return
        }

        try {
            setIsEmailing(true)
            setSaveError('')
            setShowEmailLinkConfirm(false)
            await onSendPrimary(job)
        } catch (error) {
            if (error instanceof ConfirmedDeliveryStatusError) setDispatchStatusRecoveryRequired(true)
            setSaveError(error instanceof Error ? error.message : 'The job email flow did not complete.')
        } finally {
            setIsEmailing(false)
        }
    }

    const retryDispatchStatus = async () => {
        try {
            setIsRecoveringDispatchStatus(true)
            setSaveError('')
            await onRetryConfirmedDeliveryStatus(job.gr_jobid)
            setDispatchStatusRecoveryRequired(false)
        } catch (error) {
            setSaveError(error instanceof Error ? error.message : 'The Job status update could not be retried.')
        } finally {
            setIsRecoveringDispatchStatus(false)
        }
    }

    return (
        <>
        <JobDrawerShell
            eyebrow={correctionsOnly ? `${jobBookLabel} Job Book` : 'Edit job'}
            title={correctionsOnly ? `Edit ${jobBookLabel} Job Book entry` : job.gr_jobnumber || 'Unnumbered job'}
            className={correctionsOnly ? 'job-book-intake-drawer' : undefined}
            busy={isSaving || isDeleting || isEmailing || isRecoveringDispatchStatus || locationSaving}
            onClose={onClose}
            headerAction={!correctionsOnly && <div className="job-drawer-header-actions">
                {onToggleWatch && <button
                    type="button"
                    className={watched ? 'job-drawer-watch-action watching' : 'job-drawer-watch-action'}
                    aria-pressed={watched}
                    disabled={isUpdatingWatch}
                    onClick={() => {
                        setIsUpdatingWatch(true)
                        void onToggleWatch().catch((error) => setSaveError(error instanceof Error ? error.message : 'The watchlist could not be updated.')).finally(() => setIsUpdatingWatch(false))
                    }}
                >
                    {isUpdatingWatch ? 'Updating…' : watched ? 'Watching' : 'Watch'}
                </button>}
                <button
                    type="button"
                    className={`job-drawer-email-action${azureJobCards ? '' : ` status-${jobCardStatus}`}`}
                    title={emailTitle}
                    onClick={() => void emailJob()}
                    disabled={coreStatus !== 'ready' || isSaving || isDeleting || isEmailing || !canEmailJob}
                >
                    {emailLabel}
                </button>
            </div>}
            footer={
                <>
                    <div className="job-edit-footer-leading">
                        {!correctionsOnly && !hasAllocatedJobNumber(job) && <button
                            type="button"
                            className="job-edit-delete-button"
                            onClick={() => {
                                setDeleteError('')
                                setShowDeleteConfirm(true)
                            }}
                            disabled={isSaving || coreStatus !== 'ready'}
                        >
                            Delete job
                        </button>}
                        {saveError || saveBlockedReason
                            ? <span className="job-edit-save-error" role="alert">{saveError || saveBlockedReason}</span>
                            : <span>{locationPending ? 'Save or cancel the equipment location change before saving the Job.' : correctionsOnly ? `Editing Job Book ${job.gr_jobnumber || 'entry'}.` : 'Save to update this job in Dataverse.'}</span>}
                        {dispatchStatusRecoveryRequired && <button type="button" disabled={isRecoveringDispatchStatus} onClick={() => void retryDispatchStatus()}>{isRecoveringDispatchStatus ? 'Retrying status…' : 'Retry status update'}</button>}
                        {correctionsOnly && saveBlockedReason && <button type="button" onClick={onReloadCorrections}>Reload latest details</button>}
                    </div>
                    <div className="job-edit-footer-actions">
                        <button type="button" onClick={onClose} disabled={isSaving || locationSaving}>Cancel</button>
                        <button
                            type="button"
                            className="primary"
                            onClick={saveChanges}
                            disabled={isSaving || locationPending || locationSaving || !editorReady || Boolean(saveBlockedReason)}
                        >
                            {isSaving ? 'Saving...' : 'Save changes'}
                        </button>
                    </div>
                </>
            }
        >
            {!correctionsOnly && <nav className="job-edit-tabs" aria-label="Job sections">
                <button
                    type="button"
                    className={activeTab === 'details' ? 'active' : ''}
                    aria-selected={activeTab === 'details'}
                    role="tab"
                    onClick={() => setActiveTab('details')}
                >
                    Details
                </button>
                <button
                    type="button"
                    className={activeTab === 'office' ? 'active' : ''}
                    aria-selected={activeTab === 'office'}
                    role="tab"
                    onClick={() => setActiveTab('office')}
                >
                    Office
                </button>
                <button
                    type="button"
                    className={activeTab === 'scheduling' ? 'active' : ''}
                    aria-selected={activeTab === 'scheduling'}
                    role="tab"
                    onClick={() => setActiveTab('scheduling')}
                >
                    Scheduling
                    {jobScheduleCount > 0 && <span>{jobScheduleCount}</span>}
                </button>
                <button
                    type="button"
                    className={activeTab === 'quotes' ? 'active' : ''}
                    aria-selected={activeTab === 'quotes'}
                    role="tab"
                    onClick={() => setActiveTab('quotes')}
                >
                    Quotes
                    {quotes.length > 0 && <span>{quotes.length}</span>}
                </button>
                <button
                    type="button"
                    className={activeTab === 'jobcard' ? 'active' : ''}
                    aria-selected={activeTab === 'jobcard'}
                    role="tab"
                    onClick={() => setActiveTab('jobcard')}
                >
                    Job card
                </button>
            </nav>}
            <div className="job-edit-tab-panel" role="tabpanel">
                {coreStatus === 'loading' && <div className="job-progressive-state" role="status">
                    <strong>Refreshing latest Job details…</strong>
                    <span>The drawer is open; editing will be available as soon as the current Dataverse record arrives.</span>
                </div>}
                {coreStatus === 'error' && <div className="job-progressive-state error" role="alert">
                    <strong>Latest Job details unavailable</strong>
                    <span>{coreError || 'The focused Job refresh did not complete.'}</span>
                    <button type="button" onClick={() => { void focusedJobQuery.refetch().catch(() => undefined) }}>Try again</button>
                </div>}
                {activeTab === 'details' && !correctionsOnly && <div className="job-edit-record-meta">
                    <span>Created by</span>
                    <strong>{job.createdby?.fullname || 'Not recorded'}</strong>
                </div>}
                {activeTab === 'details' && correctionsOnly && <>
                    <div className="job-book-intake-meta"><div><span>Job number</span><strong>{job.gr_jobnumber || 'Unnumbered'}</strong></div><div><span>Created by</span><strong>{job.createdby?.fullname || 'Not recorded'}</strong></div><div><span>Entry date</span><strong>{job.createdon ? new Date(job.createdon).toLocaleDateString('en-NZ') : '—'}</strong></div></div>
                    <fieldset className="job-book-intake-section job-create-fields" disabled={coreStatus !== 'ready' || isSaving}>
                        {referenceDataStatus === 'loading' || referenceDataStatus === 'idle'
                            ? <div className="job-progressive-state job-edit-field-wide" role="status"><strong>Loading Equipment and customer choices…</strong></div>
                            : referenceDataStatus === 'error'
                                ? <div className="job-progressive-state error job-edit-field-wide" role="alert"><strong>Editor choices could not be loaded</strong><span>{referenceDataError}</span></div>
                                : <JobRelationshipFields correctionsOnly allowCorrectionMasterCreation={allowCorrectionMasterCreation} allowCorrectionContactCreation={allowCorrectionContactCreation} manageEquipmentLocation useLocationSummary deferLocationUntilEquipmentChoice
                                    onLocationPendingChange={setLocationPending} onLocationSavingChange={setLocationSaving}
                                    unknownEquipmentOption={{
                                        selected: !draft.equipmentId,
                                        label: 'Equipment not known yet',
                                        description: 'Match or add the Equipment later.',
                                        onChange: (selected) => {
                                            if (selected) setDraft((current) => ({ ...current, equipmentId: '' }))
                                        },
                                    }}
                                    editor={editor} equipmentList={equipmentList} customers={customers}
                                    onCreateCustomer={onCreateCustomer} onCreateSite={onCreateSite} onCreateContact={onCreateContact} onCreateEquipment={onCreateEquipment}
                                    onSearchEquipment={onSearchEquipment} onSearchCustomers={onSearchCustomers} onLoadCustomerSites={onLoadCustomerSites}
                                    onLoadSiteContacts={onLoadSiteContacts} onLoadEquipment={onLoadEquipment} onLoadEquipmentServicePlans={onLoadEquipmentServicePlans} />}
                    </fieldset>
                    <fieldset className="job-book-intake-section" disabled={coreStatus !== 'ready' || isSaving}>
                        <JobCoreFields showWorkflowFields={false} showJobClassification jobClassificationEditable
                            allowEmptyJobType={!job.gr_jobtype}
                            jobTypeOptions={job.gr_jobtype === JOB_TYPES.WOF || job.gr_jobtype === JOB_TYPES.SITE_CHECK
                                ? JOB_TYPE_OPTIONS.filter((option) => option.value === job.gr_jobtype)
                                : STANDARD_JOB_TYPE_OPTIONS}
                            mechanicEditable={canCorrectMechanic} correctionsOnly draft={draft} setDraft={setDraft} mechanics={mechanics} jobBookJob={job} />
                    </fieldset>
                </>}
                {activeTab === 'details' && !correctionsOnly && (
                    <div className="job-edit-grid">
                        {referenceDataStatus === 'loading' || referenceDataStatus === 'idle'
                            ? <div className="job-progressive-state job-edit-field-wide" role="status">
                                <strong>Loading Equipment and customer choices…</strong>
                                <span>Core Job fields are available independently; relationship editing and saving will unlock shortly.</span>
                            </div>
                            : referenceDataStatus === 'error'
                                ? <div className="job-progressive-state error job-edit-field-wide" role="alert">
                                    <strong>Editor choices could not be loaded</strong>
                                    <span>{referenceDataError || 'Equipment, customer, Site, Quote, or assignment data is unavailable.'}</span>
                                    {onPrepareReferenceData && <button type="button" onClick={() => { void onPrepareReferenceData().catch(() => undefined) }}>Try again</button>}
                                </div>
                                : <>
                                    <JobRelationshipFields
                                        correctionsOnly={correctionsOnly}
                                        manageEquipmentLocation
                                        useLocationSummary
                                        onLocationPendingChange={setLocationPending}
                                        onLocationSavingChange={setLocationSaving}
                                        editor={editor}
                                        equipmentList={equipmentList}
                                        customers={customers}
                                        onCreateCustomer={onCreateCustomer}
                                        onCreateSite={onCreateSite}
                                        onCreateContact={onCreateContact}
                                        onCreateEquipment={onCreateEquipment}
                                        onSearchEquipment={onSearchEquipment}
                                        onSearchCustomers={onSearchCustomers}
                                        onLoadCustomerSites={onLoadCustomerSites}
                                        onLoadSiteContacts={onLoadSiteContacts}
                                        onLoadEquipment={onLoadEquipment}
                                        onLoadEquipmentServicePlans={onLoadEquipmentServicePlans}
                                    />
                                </>}
                        <fieldset className="job-progressive-fieldset" disabled={coreStatus !== 'ready'}>
                            <JobCoreFields
                                sectionDivider
                                allowEmptyJobType={UNIFIED_JOB_WALKTHROUGH && !job.gr_jobtype}
                                jobTypeOptions={job.gr_jobtype === JOB_TYPES.WOF || job.gr_jobtype === JOB_TYPES.SITE_CHECK
                                    ? JOB_TYPE_OPTIONS.filter((option) => option.value === job.gr_jobtype)
                                    : STANDARD_JOB_TYPE_OPTIONS}
                                draft={draft}
                                setDraft={setDraft}
                                mechanics={mechanics}
                                equipment={equipmentList.find((item) => item.gr_equipmentid === draft.equipmentId)}
                                jobBookJob={job}
                            />
                        </fieldset>
                        {jobRequiresMaintenance(draft.jobType) && <JobMaintenanceSummary
                            equipment={equipmentList.find((item) => item.gr_equipmentid === draft.equipmentId)}
                            servicePlans={servicePlans.filter((plan) => plan._gr_equipment_value?.toLowerCase() === draft.equipmentId.toLowerCase())}
                        />}
                        {!correctionsOnly && job.gr_status === JOB_STATUSES.COMPLETE && <div className="job-completion-history job-edit-field-wide">
                            <span>Hour Meter at Completion</span>
                            <strong>{job.gr_hourmeter == null ? 'Not recorded' : `${job.gr_hourmeter.toLocaleString('en-NZ')} hours${job.gr_hourmeterreadingtype === HOUR_METER_READING_TYPES.ESTIMATED ? ' · Estimated' : ''}`}</strong>
                            <small>Reading date: {(job.gr_hourmeterrecordeddate ?? job.gr_completeddate)?.slice(0, 10) || 'Not recorded'}</small>
                        </div>}

                    </div>
                )}

                {activeTab === 'office' && <JobOfficeFields action={officeAction} owner={officeActionOwner} attentionRequired={officeAttentionRequired} updates={officeUpdates} onActionChange={setOfficeAction} onOwnerChange={setOfficeActionOwner} onAttentionRequiredChange={setOfficeAttentionRequired} onAddUpdate={async (text) => { await onSaveOfficeAttention(job.gr_jobid, officeAttentionRequired); return onCreateOfficeUpdate({ jobId: job.gr_jobid, jobNumber: job.gr_jobnumber, text }) }} />}

                {activeTab === 'scheduling' && (
                    <div className="job-edit-grid">
                        <JobScheduleFields
                            jobId={job.gr_jobid}
                            scheduleOptions={scheduleOptions}
                            onCreate={onCreateScheduleOption}
                            onUpdate={onUpdateScheduleOption}
                            onDelete={onDeleteScheduleOption}
                        />
                    </div>
                )}

                {activeTab === 'quotes' && (
                    <div className="job-edit-grid">
                        {jobQuotesStatus === 'ready'
                            ? <JobQuotesSection
                                quotes={focusedQuotes}
                                onCreateQuote={() => onCreateQuote(job.gr_jobid)}
                                onOpenQuote={onOpenQuote}
                            />
                            : <div className={`job-progressive-state job-edit-field-wide${jobQuotesStatus === 'error' ? ' error' : ''}`} role={jobQuotesStatus === 'error' ? 'alert' : 'status'}>
                                <strong>{jobQuotesStatus === 'error' ? 'Quotes unavailable' : 'Loading Quotes…'}</strong>
                                <span>{jobQuotesStatus === 'error' ? jobQuotesError : 'Only Quotes linked to this Job are loading.'}</span>
                                {jobQuotesStatus === 'error' && <button type="button" onClick={() => { void jobQuotesQuery.refetch().catch(() => undefined) }}>Try again</button>}
                            </div>}
                    </div>
                )}

                {activeTab === 'jobcard' && (
                    jobAssignmentsStatus !== 'ready'
                        ? <div className={`job-progressive-state${jobAssignmentsStatus === 'error' ? ' error' : ''}`} role={jobAssignmentsStatus === 'error' ? 'alert' : 'status'}>
                            <strong>{jobAssignmentsStatus === 'error' ? 'Job Card assignments unavailable' : 'Loading technician assignments…'}</strong>
                            <span>{jobAssignmentsStatus === 'error' ? jobAssignmentsError : 'Only technician assignments linked to this Job are loading.'}</span>
                            {jobAssignmentsStatus === 'error' && <button type="button" onClick={() => { void jobAssignmentsQuery.refetch().catch(() => undefined) }}>Try again</button>}
                        </div>
                        : jobCardStatusLoad === 'loading'
                            ? <div className="job-progressive-state" role="status">
                                <strong>Loading Job Card history and photos…</strong>
                                <span>This larger section is fetched only when it is opened.</span>
                            </div>
                            : jobCardStatusLoad === 'error'
                                ? <div className="job-progressive-state error" role="alert">
                                    <strong>Job Card details unavailable</strong>
                                    <span>{jobCardError}</span>
                                    <button type="button" onClick={() => { void jobCardMetadataQuery.refetch().catch(() => undefined) }}>Try again</button>
                                </div>
                                : <JobCardFields
                                    job={jobCardDetails ? { ...job, ...jobCardDetails } : job}
                                    mechanics={mechanics}
                                    assignments={focusedAssignments}
                                    onStatusChange={onJobCardStatusChange}
                                    onCreateAssignment={createAssignmentAndRefresh}
                                    onSendPrimary={onSendPrimary}
                                    onSendAssignment={sendAssignmentAndRefresh}
                                    onDispatchStatusRecoveryRequired={(message) => { setDispatchStatusRecoveryRequired(true); setSaveError(message) }}
                                    onDeleteAssignment={deleteAssignmentAndRefresh}
                                    onLoadPhoto={onLoadJobPhoto}
                                />
                )}
            </div>
        </JobDrawerShell>

        {showDeleteConfirm && <EditDrawerConfirmation
            eyebrow="Delete job"
            title={`Delete ${job.gr_jobnumber || 'this unnumbered job'}?`}
            message="This permanently removes the job from Dataverse. This action cannot be undone."
            error={deleteError}
            isBusy={isDeleting}
            confirmLabel={isDeleting ? 'Deleting...' : 'Delete job'}
            onCancel={() => setShowDeleteConfirm(false)}
            onConfirm={() => void deleteJob()}
        />}
        {showEmailLinkConfirm && <EditDrawerConfirmation
            eyebrow="Replace secure link"
            title="Generate a new technician submission link?"
            message="Generating a new link will invalidate the previous technician submission link for this Job."
            isBusy={isEmailing}
            confirmLabel={isEmailing ? 'Generating...' : 'Generate and email'}
            onCancel={() => setShowEmailLinkConfirm(false)}
            onConfirm={() => void emailJob(true)}
        />}
        </>
    )
}
