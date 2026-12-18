export const COMPLETE_JOB_STATUS = 122830003
export const SERVICE_JOB_TYPE = 122830001
export const ACTUAL_READING_TYPE = 122830000
export const PLANNED_SERVICE_TYPES = new Set([122830000, 122830001, 122830002])

export function dateOnly(value) {
    const match = String(value || '').match(/^\d{4}-\d{2}-\d{2}/)
    if (!match) return ''
    const parsed = new Date(`${match[0]}T00:00:00Z`)
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === match[0] ? match[0] : ''
}

export function approvalReference(jobNumber, reading, recordedDate) {
    return `greentree-job-story|${String(jobNumber || '').trim().toUpperCase()}|${reading}|${recordedDate}`.slice(0, 100)
}

function normalizedJobNumber(value) {
    return String(value || '').trim().toUpperCase()
}

export function summarizeLabour(rows, jobNumber) {
    const expected = normalizedJobNumber(jobNumber)
    const matching = rows.filter((row) => normalizedJobNumber(row.gr_jobnumber) === expected
        && row.statecode !== 1
        && row.gr_haslabour === true
        && Number(row.gr_totalhours || 0) > 0)
    const dates = matching.flatMap((row) => [dateOnly(row.gr_firstworkdate), dateOnly(row.gr_latestworkdate)]).filter(Boolean).sort()
    return {
        rows: matching.length,
        totalHours: Math.round(matching.reduce((total, row) => total + Number(row.gr_totalhours || 0), 0) * 10_000) / 10_000,
        firstWorkDate: dates[0] || '',
        latestWorkDate: dates.at(-1) || '',
    }
}

export function assessHistoricalServiceCompletion({
    job,
    labour,
    greenTree,
    minimumWorkDate = '2026-10-20',
    today = new Date().toISOString().slice(0, 10),
}) {
    const jobNumber = normalizedJobNumber(job.gr_jobnumber)
    const meterDate = dateOnly(job.gr_hourmeterrecordeddate)
    const createdDate = dateOnly(job.createdon)
    const currentHours = Number(job.gr_hourmeter)
    const greenTreeStatus = String(job.gr_greentreestatus || '').trim().toLowerCase()
    const latestWorkDate = dateOnly(labour?.latestWorkDate)
    const expectedCurrentReference = approvalReference(jobNumber, currentHours, meterDate)
    let reasonCode = ''

    if (!jobNumber) reasonCode = 'missing-job-number'
    else if (!job?.['@odata.etag']) reasonCode = 'missing-etag'
    else if (job.statecode !== 0) reasonCode = 'inactive-job'
    else if (job.gr_registrationvoid === true) reasonCode = 'registration-void'
    else if (job.gr_jobtype !== SERVICE_JOB_TYPE) reasonCode = 'not-service-job'
    else if (!PLANNED_SERVICE_TYPES.has(job.gr_servicetype)) reasonCode = 'not-a-b-c-service'
    else if (job.gr_status === COMPLETE_JOB_STATUS) reasonCode = 'already-complete'
    else if (dateOnly(job.gr_completeddate)) reasonCode = 'existing-completion-date'
    else if (!job._gr_equipment_value) reasonCode = 'missing-equipment'
    else if (!['closed', 'finalised'].includes(greenTreeStatus)) reasonCode = 'greentree-not-terminal'
    else if (!Number.isSafeInteger(currentHours) || currentHours < 0 || currentHours > 100000) reasonCode = 'invalid-current-hours'
    else if (job.gr_hourmeterreadingtype !== ACTUAL_READING_TYPE) reasonCode = 'reading-not-actual'
    else if (!meterDate) reasonCode = 'missing-meter-date'
    else if (String(job.gr_hourmeterapprovalreference || '') !== expectedCurrentReference) reasonCode = 'unverified-meter-provenance'
    else if (!latestWorkDate) reasonCode = 'no-positive-labour-date'
    else if (latestWorkDate < minimumWorkDate) reasonCode = 'work-before-history-boundary'
    else if (latestWorkDate > today) reasonCode = 'future-work-date'
    else if (createdDate && latestWorkDate < createdDate) reasonCode = 'work-before-job-created'
    else if (latestWorkDate > meterDate) reasonCode = 'work-after-meter-evidence'
    else if (greenTree?.status !== 'found') reasonCode = `greentree-${greenTree?.status || 'not-checked'}`
    else if (greenTree.classification !== 'exact-smr') reasonCode = `greentree-${greenTree.classification || 'invalid-smr'}`
    else if (greenTree.reading !== currentHours) reasonCode = 'greentree-smr-mismatch'
    else if (greenTree.completeDate && latestWorkDate > greenTree.completeDate) reasonCode = 'work-after-greentree-completion'

    return {
        eligible: !reasonCode,
        reasonCode,
        jobNumber,
        currentHours,
        currentMeterDate: meterDate,
        createdDate,
        latestWorkDate,
        proposedCompletedDate: reasonCode ? '' : latestWorkDate,
        proposedMeterDate: reasonCode ? '' : latestWorkDate,
        proposedApprovalReference: reasonCode ? '' : approvalReference(jobNumber, currentHours, latestWorkDate),
    }
}
