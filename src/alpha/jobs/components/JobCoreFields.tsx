import type { Dispatch, SetStateAction } from 'react'
import type { Mechanic } from '../types/mechanic.types'
import { JOB_TYPE_OPTIONS, type JobType } from '../types/jobType.types'
import { jobRequiresMaintenance } from '../types/jobType.types'
import type { JobEditorDraft } from '../hooks/useJobEditor'
import { JOB_STATUS_OPTIONS, type JobStatus } from '../types/jobStatus.types'
import { SERVICE_TYPES, SERVICE_TYPE_OPTIONS, type ServiceType } from '../../equipment/servicePlans/equipmentServicePlan.types'
import type { Equipment } from '../types/equipment.types'
import type { Job } from '../types/job.types'
import JobDetailsFields from './JobDetailsFields'
import { EXTERNAL_SUPPLIER_ASSIGNMENT_ENABLED } from '../domain/externalSupplierAssignment'

type Props = {
    draft: JobEditorDraft
    setDraft: Dispatch<SetStateAction<JobEditorDraft>>
    mechanics: Mechanic[]
    mechanicsLoading?: boolean
    mechanicsError?: string
    onRetryMechanics?: () => void
    allowEmptyJobType?: boolean
    jobTypeError?: string
    jobTypeOptions?: typeof JOB_TYPE_OPTIONS
    equipment?: Equipment
    jobBookJob?: Job
    correctionsOnly?: boolean
    showWorkflowFields?: boolean
    showJobClassification?: boolean
    jobClassificationEditable?: boolean
    mechanicEditable?: boolean
    stagingOnly?: boolean
    sectionDivider?: boolean
}

export default function JobCoreFields({ draft, setDraft, mechanics, mechanicsLoading = false, mechanicsError = '', onRetryMechanics, jobBookJob, allowEmptyJobType = false, jobTypeError = '', jobTypeOptions = JOB_TYPE_OPTIONS, correctionsOnly = false, showWorkflowFields = true, showJobClassification = showWorkflowFields, jobClassificationEditable = !correctionsOnly, mechanicEditable = !correctionsOnly, sectionDivider = false }: Props) {
    return (
        <>
            <JobDetailsFields
                divided={sectionDivider}
                additionalFields={showJobClassification || showWorkflowFields ? <>
                    {showJobClassification && <div className={`job-classification-fields job-edit-field-wide${jobRequiresMaintenance(draft.jobType) ? ' has-service-type' : ''}`}>
                        <label className="job-edit-field">
                            <span>Job type</span>
                            <select disabled={!jobClassificationEditable} value={draft.jobType} onChange={(event) => {
                                const jobType = event.target.value ? Number(event.target.value) as JobType : ''
                                setDraft((current) => ({
                                    ...current,
                                    jobType,
                                    serviceType: jobRequiresMaintenance(jobType) ? current.serviceType : SERVICE_TYPES.NONE,
                                }))
                            }}>
                                {allowEmptyJobType && <option value="">Select job type</option>}
                                {jobTypeOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                            </select>
                            {jobTypeError && !draft.jobType && <small className="job-edit-field-error" role="alert">{jobTypeError}</small>}
                        </label>
                        {jobRequiresMaintenance(draft.jobType) && <label className="job-edit-field">
                            <span>Service type *</span>
                            <select disabled={!jobClassificationEditable} value={draft.serviceType} onChange={(event) => setDraft((current) => ({
                                ...current,
                                serviceType: Number(event.target.value) as ServiceType,
                            }))}>
                                <option value={SERVICE_TYPES.NONE}>Select service type</option>
                                {SERVICE_TYPE_OPTIONS.filter((option) => option.value !== SERVICE_TYPES.NONE).map((option) => (
                                    <option key={option.value} value={option.value}>{option.label}</option>
                                ))}
                            </select>
                        </label>}
                    </div>}
                    {showWorkflowFields && <label className="job-edit-field">
                        <span>Status</span>
                        <select disabled={correctionsOnly} value={draft.status} onChange={(event) => { const status = Number(event.target.value) as JobStatus; setDraft((current) => ({ ...current, status })) }}>
                            {JOB_STATUS_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                        </select>
                    </label>}
                </> : undefined}
                description={draft.description}
                onDescriptionChange={(description) => setDraft((current) => ({ ...current, description }))}
                mechanics={mechanics}
                mechanicId={draft.mechanicId}
                mechanicName={jobBookJob?.gr_Mechanic?.gr_name ?? ''}
                onMechanicChange={mechanicEditable ? (mechanicId) => setDraft((current) => ({ ...current, mechanicId })) : undefined}
                allowExternalSupplier={mechanicEditable && EXTERNAL_SUPPLIER_ASSIGNMENT_ENABLED}
                externalSupplierDetails={draft.externalSupplierDetails}
                externalSupplierSelected={draft.externalSupplierSelected}
                onExternalSupplierDetailsChange={mechanicEditable ? (externalSupplierDetails) => setDraft((current) => ({ ...current, externalSupplierDetails })) : undefined}
                onExternalSupplierSelectedChange={mechanicEditable ? (externalSupplierSelected) => setDraft((current) => ({ ...current, externalSupplierSelected })) : undefined}
                mechanicsLoading={mechanicsLoading}
                mechanicsError={mechanicsError}
                onRetryMechanics={onRetryMechanics}
                customerPo={draft.orderNumber}
                onCustomerPoChange={(orderNumber) => setDraft((current) => ({ ...current, orderNumber }))}
            />

        </>
    )
}
