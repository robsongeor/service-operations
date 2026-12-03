import { useState } from 'react'
import EditDrawerConfirmation from '../../shared/drawer/EditDrawerConfirmation'
import EditDrawerFormDialog from '../../shared/drawer/EditDrawerFormDialog'
import {
    SERVICE_TYPE_OPTIONS,
    SERVICE_TYPES,
    type EquipmentServicePlan,
    type PlannedServiceType,
} from '../../equipment/servicePlans/equipmentServicePlan.types'
import type { EquipmentMaintenanceSetupInput } from '../../equipment/servicePlans/maintenanceConfiguration'
import { resolveEffectiveServicePlans } from '../../equipment/servicePlans/servicePlanCalculations'
import {
    isLargeHourMeterIncrease,
    isHistoricalHourMeterReading,
    jobCompletionDateTime,
    resolveCompletionEquipment,
    resolveCompletionServiceType,
    validateCompletionHourMeter,
    validateHourMeterRecordedDate,
    validateJobCompletionDate,
    validateWofCompletionExpiry,
    type JobCompletionRequest,
} from '../completion/jobCompletion'
import type { Equipment } from '../types/equipment.types'
import type { Job } from '../types/job.types'
import { JOB_TYPES, getJobTypeLabel } from '../types/jobType.types'
import { formatWofDateOnly } from '../../wof/utils/wofRules'
import { currentNewZealandDateOnly, defaultWofExpiryDate, newZealandDateOnly } from '../../shared/dates/dateOnly'
import './JobCompletionWorkflow.css'
import { calculateEquipmentUsageForecast, estimateHourMeterReading, resolveLatestHourMeterReading } from '../../equipment/servicePlans/equipmentUsageForecast'
import { HOUR_METER_CLASSIFICATION_ENABLED, HOUR_METER_READING_TYPES, type HourMeterReadingType } from '../../equipment/hourMeter/hourMeterReading.types'
import { JOB_STATUSES } from '../types/jobStatus.types'

type Props = {
    request: JobCompletionRequest | null
    equipment: Equipment[]
    jobs: Job[]
    servicePlans: EquipmentServicePlan[]
    isCompleting: boolean
    error: string
    onCancel: () => void
    onSetupMaintenance: (equipment: Equipment, input: EquipmentMaintenanceSetupInput) => Promise<void>
    onCompleteStandard: (hourMeter: number, readingType: HourMeterReadingType, readingDate: string, completionDate: string) => Promise<void>
    onCompleteService: (hourMeter: number, readingType: HourMeterReadingType, readingDate: string, completionDate: string) => Promise<void>
    onCompleteWof: (newExpiry: string, hourMeter: number, readingType: HourMeterReadingType, readingDate: string, completionDate: string) => Promise<void>
}

const plannedServiceLabel = (serviceType: PlannedServiceType) => SERVICE_TYPE_OPTIONS
    .find((option) => option.value === serviceType)?.label ?? 'Service'

export default function JobCompletionWorkflow({ request, equipment, jobs, servicePlans, isCompleting, error, onCancel, onCompleteStandard, onCompleteService, onCompleteWof }: Props) {
    const selectedEquipment = request ? resolveCompletionEquipment(request, equipment) : undefined
    const serviceType = request ? resolveCompletionServiceType(request) : null
    const jobNumber = request
        ? request.pendingSave?.jobNumber.trim() || request.job.gr_jobnumber?.trim() || 'Not assigned'
        : 'Not assigned'
    const latestHourMeterReading = selectedEquipment ? resolveLatestHourMeterReading(selectedEquipment, jobs) : null
    const currentHourMeter = latestHourMeterReading?.hours ?? 0
    const [hourMeter, setHourMeter] = useState('')
    const [wofExpiryInput, setWofExpiryInput] = useState({ jobId: '', value: '' })
    const [validationError, setValidationError] = useState('')
    const [hourMeterWarning, setHourMeterWarning] = useState<'large' | 'lower' | null>(null)
    const [useEstimatedReading, setUseEstimatedReading] = useState(false)
    const [completionDateInput, setCompletionDateInput] = useState({ jobId: '', value: '' })

    const completionDate = request && completionDateInput.jobId === request.job.gr_jobid
        ? completionDateInput.value
        : request
            ? newZealandDateOnly(request.pendingSave?.completedDate ?? request.job.gr_completeddate ?? '') || currentNewZealandDateOnly()
            : currentNewZealandDateOnly()
    const readingDate = completionDate
    const currentHourMeterRecordedDate = latestHourMeterReading?.date ?? null

    const usageForecast = selectedEquipment ? calculateEquipmentUsageForecast(selectedEquipment, jobs) : null
    const estimatedReading = selectedEquipment && usageForecast
        ? estimateHourMeterReading(usageForecast, selectedEquipment, new Date(`${completionDate}T12:00:00Z`))
        : null
    const hasPreviousJobReading = Boolean(usageForecast?.readings.some((reading) => reading.id !== 'equipment-current'
        && reading.timestamp <= Date.parse(`${completionDate}T23:59:59Z`)
        && reading.assessment !== 'Potentially incorrect'
        && reading.assessment !== 'Possible reset'))
    const canUseEstimatedReading = Boolean(estimatedReading && hasPreviousJobReading)
    const isUsingEstimatedReading = useEstimatedReading && canUseEstimatedReading
    const historicalReading = isHistoricalHourMeterReading(readingDate, currentHourMeterRecordedDate)
    const readingType = isUsingEstimatedReading ? HOUR_METER_READING_TYPES.ESTIMATED : HOUR_METER_READING_TYPES.ACTUAL
    const readingValue = isUsingEstimatedReading && estimatedReading ? String(estimatedReading.hours) : hourMeter
    const readingNumber = readingValue.trim() === '' ? null : Number(readingValue)
    const plannedServiceType = serviceType === SERVICE_TYPES.A || serviceType === SERVICE_TYPES.B || serviceType === SERVICE_TYPES.C
        ? serviceType
        : null
    const completionDeferrals = request?.kind === 'service'
        && selectedEquipment
        && plannedServiceType != null
        && readingNumber != null
        && Number.isInteger(readingNumber)
        && readingNumber >= 0
        ? resolveEffectiveServicePlans(
            servicePlans.filter((plan) => !plan._gr_equipment_value
                || plan._gr_equipment_value.toLowerCase() === selectedEquipment.gr_equipmentid.toLowerCase()),
            selectedEquipment,
            [
                ...jobs.filter((job) => job.gr_jobid !== request.job.gr_jobid),
                {
                    ...request.job,
                    gr_status: JOB_STATUSES.COMPLETE,
                    gr_jobtype: JOB_TYPES.SERVICE,
                    gr_servicetype: plannedServiceType,
                    gr_hourmeter: readingNumber,
                    gr_hourmeterrecordeddate: readingDate,
                    gr_completeddate: completionDate,
                    gr_Equipment: {
                        gr_equipmentid: selectedEquipment.gr_equipmentid,
                        gr_fleet: selectedEquipment.gr_fleet,
                        gr_alternatefleetnumbers: selectedEquipment.gr_alternatefleetnumbers,
                        gr_serial: selectedEquipment.gr_serial,
                        gr_make: selectedEquipment.gr_make,
                        gr_model: selectedEquipment.gr_model,
                    },
                },
            ],
        ).filter((plan) => plan.operationalDeferral?.lastDeferredJobId === request.job.gr_jobid)
        : []
    const validateReading = () => validateHourMeterRecordedDate(readingDate)
        || validateCompletionHourMeter(readingValue, currentHourMeter, readingDate, currentHourMeterRecordedDate)
    const warnForReading = (reading: number) => {
        if (reading < currentHourMeter && !historicalReading) return 'lower' as const
        if (isLargeHourMeterIncrease(reading, currentHourMeter)) return 'large' as const
        return null
    }
    const renderCompletionEntryFields = () => <>
        <label className="job-completion-current-meter job-edit-field-wide">Current Equipment Hour Meter<output>{currentHourMeter.toLocaleString('en-NZ')} hours{currentHourMeterRecordedDate && <small>Recorded {formatWofDateOnly(currentHourMeterRecordedDate)}</small>}</output></label>
        <label>{isUsingEstimatedReading ? 'Estimated Hour Meter at Completion' : 'Hour Meter at Completion *'}<input type="number" min="0" step="1" inputMode="numeric" value={readingValue} onChange={(event) => { if (!isUsingEstimatedReading) setHourMeter(event.target.value); setValidationError('') }} autoFocus readOnly={isUsingEstimatedReading} /></label>
        <label>Job Completion Date *<input type="date" required max={currentNewZealandDateOnly()} value={completionDate} onChange={(event) => { if (request) setCompletionDateInput({ jobId: request.job.gr_jobid, value: event.target.value }); setValidationError('') }} /></label>
        {HOUR_METER_CLASSIFICATION_ENABLED && <label className="job-completion-estimate-toggle job-edit-field-wide"><input type="checkbox" checked={isUsingEstimatedReading} disabled={!canUseEstimatedReading} onChange={(event) => { setUseEstimatedReading(event.target.checked); setValidationError('') }} /><span><strong>Technician did not record hours</strong>{isUsingEstimatedReading && estimatedReading
            ? <><b className="job-completion-estimate-value">Estimated: {estimatedReading.hours.toLocaleString('en-NZ')} hours</b><small>{estimatedReading.confidenceScore}% {estimatedReading.confidence} confidence. Calculated from previous Jobs, not editable, and saved as Estimated.</small></>
            : <small>{canUseEstimatedReading ? 'Use an estimate calculated from previous Jobs.' : 'No usable previous Job reading is available, so an estimate cannot be generated.'}</small>}</span></label>}
        {historicalReading && <p className="job-completion-historical-note job-edit-field-wide">This Job is earlier than the Equipment's current reading. Its hours will be retained in history without replacing the current meter.</p>}
    </>

    if (!request) return null

    if (request.kind === 'standard') {
        const submitStandard = () => {
            if (isCompleting) return
            const nextError = validateJobCompletionDate(completionDate) || validateReading()
            setValidationError(nextError)
            if (nextError) return
            const reading = Number(readingValue)
            const warning = warnForReading(reading)
            if (warning) {
                setHourMeterWarning(warning)
                return
            }
            void onCompleteStandard(reading, readingType, readingDate, completionDate)
        }
        return <>
            <EditDrawerFormDialog eyebrow="Job completion" title="Complete Job" dialogClassName="job-completion-dialog" fieldsClassName="job-completion-fields" error={validationError || error} isBusy={isCompleting} submitLabel={isCompleting ? 'Completing…' : 'Complete Job'} onCancel={onCancel} onSubmit={submitStandard}>
                <div className="job-completion-reference"><span>Job Number</span><strong>{jobNumber}</strong></div>
                <div className="job-completion-equipment">
                    <span>Equipment</span>
                    <strong>{selectedEquipment?.gr_fleet || 'No fleet number'}</strong>
                    <p>{[selectedEquipment?.gr_make, selectedEquipment?.gr_model].filter(Boolean).join(' ') || 'Make and model not recorded'}</p>
                </div>
                <div className="job-completion-service"><span>Job Type</span><strong>{getJobTypeLabel(request.job.gr_jobtype)}</strong></div>
                {renderCompletionEntryFields()}
                <div className="job-completion-summary"><strong>This will update:</strong><ul><li>Job Completion Date</li><li>Equipment Current Hour Meter</li><li>Job Hour Meter</li><li>Job Status</li></ul></div>
            </EditDrawerFormDialog>
            {hourMeterWarning && <EditDrawerConfirmation eyebrow="Confirm hour meter" title={hourMeterWarning === 'lower' ? 'Lower hour meter reading' : 'Large hour meter increase'} message={hourMeterWarning === 'lower' ? 'This dated reading is lower than the current Equipment meter and may indicate a meter reset. Continue with this clearly signalled reading?' : 'The entered hour meter is much higher than the current equipment reading. Are you sure this is correct?'} error={error} isBusy={isCompleting} confirmLabel="Continue" onCancel={() => setHourMeterWarning(null)} onConfirm={() => void onCompleteStandard(Number(readingValue), readingType, readingDate, completionDate)} />}
        </>
    }

    if (request.kind === 'wof') {
        const wofExpiry = wofExpiryInput.jobId === request.job.gr_jobid
            ? wofExpiryInput.value
            : defaultWofExpiryDate()
        const submitWof = () => {
            if (isCompleting) return
            const nextError = validateJobCompletionDate(completionDate) || validateWofCompletionExpiry(
                wofExpiry,
                selectedEquipment?.gr_currentwofexpiry,
                jobCompletionDateTime(completionDate),
            )
            setValidationError(nextError)
            if (nextError) return
            const hourError = validateReading()
            setValidationError(hourError)
            if (hourError) return
            const reading = Number(readingValue)
            const warning = warnForReading(reading)
            if (warning) {
                setHourMeterWarning(warning)
                return
            }
            void onCompleteWof(wofExpiry, reading, readingType, readingDate, completionDate)
        }
        return <>
        <EditDrawerFormDialog
            eyebrow="Job completion"
            title="Complete WOF Job"
            dialogClassName="job-completion-dialog"
            fieldsClassName="job-completion-wof-fields"
            error={validationError || error}
            isBusy={isCompleting}
            submitLabel={isCompleting ? 'Completing…' : 'Complete WOF Job'}
            onCancel={onCancel}
            onSubmit={submitWof}
        >
            <div className="job-completion-reference">
                <span>Job Number</span>
                <strong>{jobNumber}</strong>
            </div>
            <div className="job-completion-equipment">
                <span>Equipment</span>
                <strong>{selectedEquipment?.gr_fleet || 'No fleet number'}</strong>
                <p>{[selectedEquipment?.gr_make, selectedEquipment?.gr_model].filter(Boolean).join(' ') || 'Make and model not recorded'}</p>
            </div>
            {renderCompletionEntryFields()}
            <label>
                Current WOF expiry
                <output>{formatWofDateOnly(selectedEquipment?.gr_currentwofexpiry) || 'Not recorded'}</output>
            </label>
            <label>
                New WOF expiry *
                <input
                    type="date"
                    required
                    value={wofExpiry}
                    onChange={(event) => {
                        setWofExpiryInput({ jobId: request.job.gr_jobid, value: event.target.value })
                        setValidationError('')
                    }}
                />
            </label>
            <div className="job-completion-summary">
                <strong>This will update:</strong>
                <ul>
                    <li>Job Completion Date</li>
                    <li>WOF Inspection history</li>
                    <li>Equipment current WOF expiry</li>
                    <li>Equipment Current Hour Meter</li>
                    <li>Job Hour Meter</li>
                    <li>Job status</li>
                </ul>
            </div>
        </EditDrawerFormDialog>
        {hourMeterWarning && <EditDrawerConfirmation eyebrow="Confirm hour meter" title={hourMeterWarning === 'lower' ? 'Lower hour meter reading' : 'Large hour meter increase'} message={hourMeterWarning === 'lower' ? 'This dated reading is lower than the current Equipment meter and may indicate a meter reset. Continue with this clearly signalled reading?' : 'The entered hour meter is much higher than the current equipment reading. Are you sure this is correct?'} error={error} isBusy={isCompleting} confirmLabel="Continue" onCancel={() => setHourMeterWarning(null)} onConfirm={() => void onCompleteWof(wofExpiry, Number(readingValue), readingType, readingDate, completionDate)} />}
        </>
    }

    const submit = () => {
        if (isCompleting) return
        const nextError = validateJobCompletionDate(completionDate) || validateReading()
        setValidationError(nextError)
        if (nextError) return
        const reading = Number(readingValue)
        const warning = warnForReading(reading)
        if (warning) {
            setHourMeterWarning(warning)
            return
        }
        void onCompleteService(reading, readingType, readingDate, completionDate)
    }

    return <>
        <EditDrawerFormDialog
            eyebrow="Job completion"
            title="Complete Service Job"
            dialogClassName="job-completion-dialog"
            fieldsClassName="job-completion-fields"
            error={validationError || error}
            isBusy={isCompleting}
            submitLabel={isCompleting ? 'Completing…' : 'Complete Service Job'}
            onCancel={onCancel}
            onSubmit={submit}
        >
            <div className="job-completion-reference">
                <span>Job Number</span>
                <strong>{jobNumber}</strong>
            </div>
            <div className="job-completion-equipment">
                <span>Equipment</span>
                <strong>{selectedEquipment?.gr_fleet || 'No fleet number'}</strong>
                <p>{[selectedEquipment?.gr_make, selectedEquipment?.gr_model].filter(Boolean).join(' ') || 'Make and model not recorded'}</p>
            </div>
            <div className="job-completion-service">
                <span>Service Type</span>
                <strong>{SERVICE_TYPE_OPTIONS.find((option) => option.value === serviceType)?.label ?? 'Not selected'}</strong>
            </div>
            {renderCompletionEntryFields()}
            {completionDeferrals.length > 0 && <div className="job-completion-schedule-warning job-edit-field-wide">
                <strong>Higher service work will remain outstanding</strong>
                <p>Completing this {plannedServiceType == null ? 'Service' : plannedServiceLabel(plannedServiceType)} will move the following larger service{completionDeferrals.length === 1 ? '' : 's'} to the next service visit. They will not be marked completed.</p>
                <ul>{completionDeferrals.map((plan) => {
                    const deferral = plan.operationalDeferral!
                    const operationalDue = [
                        plan.gr_nextduehours == null ? null : `${plan.gr_nextduehours.toLocaleString('en-NZ')} h`,
                        plan.gr_nextduedate ? formatWofDateOnly(plan.gr_nextduedate) : null,
                    ].filter(Boolean).join(' / ')
                    const technicalDue = [
                        deferral.technicalDueHours == null ? null : `${deferral.technicalDueHours.toLocaleString('en-NZ')} h`,
                        deferral.technicalDueDate ? formatWofDateOnly(deferral.technicalDueDate) : null,
                    ].filter(Boolean).join(' / ')
                    return <li key={plan.gr_equipmentserviceplanid}><b>{plannedServiceLabel(plan.gr_servicetype)}</b> deferred to {operationalDue || 'the next service visit'} <small>Technical due {technicalDue || 'not recorded'} · deferral {deferral.count}</small></li>
                })}</ul>
            </div>}
            <div className="job-completion-summary">
                <strong>This will update:</strong>
                <ul>
                    <li>Job Completion Date</li>
                    <li>Job Hour Meter</li>
                    <li>Job status</li>
                </ul>
            </div>
        </EditDrawerFormDialog>
        {hourMeterWarning && <EditDrawerConfirmation
            eyebrow="Confirm hour meter"
            title={hourMeterWarning === 'lower' ? 'Lower hour meter reading' : 'Large hour meter increase'}
            message={hourMeterWarning === 'lower' ? 'This dated reading is lower than the current Equipment meter and may indicate a meter reset. Continue with this clearly signalled reading?' : 'The entered hour meter is much higher than the current equipment reading. Are you sure this is correct?'}
            error={error}
            isBusy={isCompleting}
            confirmLabel="Continue"
            onCancel={() => setHourMeterWarning(null)}
            onConfirm={() => void onCompleteService(Number(readingValue), readingType, readingDate, completionDate)}
        />}
    </>
}
