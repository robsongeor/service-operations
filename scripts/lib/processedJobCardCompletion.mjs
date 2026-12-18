const TERMINAL_RECORD_STATUSES = new Set(['withdrawn', 'superseded'])
const SETTLED_METER_STATUSES = new Set(['applied', 'superseded'])
export const ELIGIBLE_JOB_STATUSES = new Set([122830000, 122830004])
export const COMPLETE_JOB_STATUS = 122830003

function normalized(value) {
    return String(value || '').trim().toLowerCase()
}

export function lifecycleKey(record) {
    const assignmentId = normalized(record.assignmentId)
    const technicianId = normalized(record.technicianId)
    return assignmentId ? `assignment:${assignmentId}` : technicianId ? `technician:${technicianId}` : 'primary'
}

function isNewer(candidate, current) {
    const candidateCreated = Date.parse(candidate.createdOn)
    const currentCreated = Date.parse(current.createdOn)
    if (Number.isFinite(candidateCreated) && Number.isFinite(currentCreated) && candidateCreated !== currentCreated) {
        return candidateCreated > currentCreated
    }
    return normalized(candidate.tokenHash).localeCompare(normalized(current.tokenHash)) > 0
}

export function latestTechnicianLifecycles(records) {
    const latest = new Map()
    for (const record of records) {
        const key = lifecycleKey(record)
        const current = latest.get(key)
        if (!current || isNewer(record, current)) latest.set(key, record)
    }
    return [...latest.values()]
}

export function requiredProcessedCards(records) {
    if (!records.length || records.length >= 501) return []
    const required = latestTechnicianLifecycles(records)
        .filter((record) => !TERMINAL_RECORD_STATUSES.has(record.status))
    if (!required.length || required.some((record) => record.status !== 'reviewed'
        || record.officeStatus !== 'processedInGreenTree')) return []
    return required
}

export function unsettledMeterCards(records) {
    return records.filter((record) => record.hourMeter != null && !SETTLED_METER_STATUSES.has(record.meterSyncStatus))
}

function validTimestamp(value) {
    const timestamp = Date.parse(value)
    return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : ''
}

export function processedCompletionDate(records) {
    const dates = records.flatMap((record) => [
        validTimestamp(record.outcomeOn),
        validTimestamp(record.reviewedOn),
        validTimestamp(record.officeActionOn),
        validTimestamp(record.submittedOn),
    ].filter(Boolean))
    return dates.sort().at(-1) || ''
}

export function classifyProcessedJob({ job, records, expectedReturns }) {
    const required = requiredProcessedCards(records)
    if (!required.length) return { outcome: 'not-all-current-cards-processed' }
    const unsettled = unsettledMeterCards(required)
    if (unsettled.length) return {
        outcome: 'meter-not-settled',
        reviewIds: unsettled.map((record) => normalized(record.reviewId)).filter(Boolean),
    }
    if (!job) return { outcome: 'missing-job' }
    if (job.statecode !== 0 || job.gr_registrationvoid === true) return { outcome: 'inactive-or-void' }
    if (job.gr_status === COMPLETE_JOB_STATUS) return { outcome: 'already-complete' }
    if (!ELIGIBLE_JOB_STATUSES.has(job.gr_status)) return { outcome: 'ineligible-status', status: job.gr_status }
    if (!expectedReturns.length || expectedReturns.some((item) => !['received', 'withdrawn'].includes(item.state))) {
        return { outcome: 'roster-not-reconciled', expectedReturns }
    }
    const completedOn = processedCompletionDate(required)
    if (!completedOn) return { outcome: 'missing-completion-date' }
    return {
        outcome: 'eligible',
        completedOn,
        reviewIds: required.map((record) => normalized(record.reviewId)).filter(Boolean).sort(),
    }
}
