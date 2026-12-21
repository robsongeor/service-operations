const JOB_STATUS_ALLOCATED = 122830000
const JOB_STATUS_UNALLOCATED = 122830001
const JOB_STATUS_COMPLETION_REVIEW = 122830004
const JOB_STATUS_COMPLETE = 122830003
const JOB_TYPE_SERVICE = 122830001
const HOUR_METER_READING_TYPE_ACTUAL = 122830000
const PLANNED_SERVICE_TYPES = new Set([122830000, 122830001, 122830002])
const MAX_PENDING_RECONCILIATION_JOBS = 100
const GUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const { enabled: meterApprovalEnabled, syncApprovedMeter, validReadingDate } = require('./jobCardMeterApproval')
const { readExpectedReturns } = require('./jobCardExpectedReturns')
const {
    getJobCardMeterDataverseApplicationToken,
    getJobCardCompletionDataverseApplicationToken,
} = require('./dataverseApplicationToken')

function lifecycleKey(record) {
    const assignmentId = String(record.assignmentId || '').trim().toLowerCase()
    const technicianId = String(record.technicianId || '').trim().toLowerCase()
    return assignmentId ? `assignment:${assignmentId}` : technicianId ? `technician:${technicianId}` : 'primary'
}

function isNewerLifecycleRecord(candidate, current) {
    const candidateCreated = Date.parse(candidate.createdOn)
    const currentCreated = Date.parse(current.createdOn)
    if (Number.isFinite(candidateCreated) && Number.isFinite(currentCreated) && candidateCreated !== currentCreated) {
        return candidateCreated > currentCreated
    }
    return String(candidate.tokenHash || '').localeCompare(String(current.tokenHash || '')) > 0
}

function latestTechnicianLifecycles(records) {
    const latest = new Map()
    records.forEach((record) => {
        const key = lifecycleKey(record)
        const current = latest.get(key)
        if (!current || isNewerLifecycleRecord(record, current)) latest.set(key, record)
    })
    return [...latest.values()]
}

function allRequiredTechnicianSubmissionsReceived(records) {
    // A truncated history cannot prove that every technician lifecycle has been accounted for.
    if (!records.length || records.length >= 501) return false
    const required = latestTechnicianLifecycles(records)
        .filter((record) => !['withdrawn', 'superseded'].includes(record.status))
    return required.length > 0 && required.every((record) => ['pendingReview', 'reviewed'].includes(record.status))
}

function allRequiredJobCardsProcessed(records) {
    if (!records.length || records.length >= 501) return false
    const required = latestTechnicianLifecycles(records)
        .filter((record) => !['withdrawn', 'superseded'].includes(record.status))
    return required.length > 0 && required.every((record) => record.status === 'reviewed')
}

function lifecycleMeter(records, allowedStatuses, evidenceLabel) {
    const readings = latestTechnicianLifecycles(records)
        .filter((record) => allowedStatuses.has(record.status) && record.hourMeter != null)
        .map((record) => ({
            record,
            hours: record.hourMeter,
            date: record.hourMeterRecordedDate,
            equipmentId: String(record.equipmentId || '').toLowerCase(),
        }))
    if (!readings.length) return null
    if (readings.some((reading) => !Number.isSafeInteger(reading.hours) || reading.hours < 0
        || !validReadingDate(reading.date) || !GUID.test(reading.equipmentId)
        || !GUID.test(reading.record.reviewId || '') || !GUID.test(reading.record.sourceJobId || ''))) {
        throw new Error(`A ${evidenceLabel} Job Card has invalid hour-meter evidence. Reconcile the evidence before continuing.`)
    }
    if (new Set(readings.map((reading) => reading.equipmentId)).size > 1) {
        throw new Error(`${evidenceLabel} Job Cards refer to different Equipment. Reconcile the Job Cards before continuing.`)
    }
    readings.sort((left, right) => right.date.localeCompare(left.date)
        || String(right.record.outcomeOn || right.record.reviewedOn || right.record.createdOn || '')
            .localeCompare(String(left.record.outcomeOn || left.record.reviewedOn || left.record.createdOn || ''))
        || String(right.record.reviewId).localeCompare(String(left.record.reviewId)))
    const latestDate = readings[0].date
    const latest = readings.filter((reading) => reading.date === latestDate)
    if (new Set(latest.map((reading) => reading.hours)).size > 1) {
        throw new Error(`${evidenceLabel} Job Cards contain different hour-meter readings for ${latestDate}. Reconcile the readings before continuing.`)
    }
    return latest[0]
}

function completionMeter(records) {
    return lifecycleMeter(records, new Set(['reviewed']), 'processed')
}

function submittedMeter(records) {
    return lifecycleMeter(records, new Set(['pendingReview', 'reviewed']), 'submitted')
}

function submittedMeterReference(meter) {
    return [meter.record.reviewId, meter.hours, meter.date, meter.equipmentId, 's'].join('|')
}

function validEtag(value) {
    return /^(W\/)?"[^"\r\n]+"$/.test(value || '')
}

function buildCompletionBatch(jobId, jobEtag, jobFields, equipmentRequest) {
    const batchBoundary = `batch_${jobId.replaceAll('-', '')}`
    const changeBoundary = `changeset_${Date.now()}_${Math.random().toString(16).slice(2)}`
    const requests = [{ entityPath: `gr_jobs(${jobId})`, etag: jobEtag, fields: jobFields }]
    if (equipmentRequest) requests.push(equipmentRequest)
    const lines = [`--${batchBoundary}`, `Content-Type: multipart/mixed; boundary=${changeBoundary}`, '']
    requests.forEach((request, index) => lines.push(
        `--${changeBoundary}`,
        'Content-Type: application/http',
        'Content-Transfer-Encoding: binary',
        `Content-ID: ${index + 1}`,
        '',
        `PATCH /api/data/v9.2/${request.entityPath} HTTP/1.1`,
        'Accept: application/json',
        'Content-Type: application/json; type=entry',
        `If-Match: ${request.etag}`,
        '',
        JSON.stringify(request.fields),
        '',
    ))
    lines.push(`--${changeBoundary}--`, `--${batchBoundary}--`, '')
    return { body: lines.join('\r\n'), contentType: `multipart/mixed; boundary=${batchBoundary}` }
}

async function completeReviewedJob({ jobId, records, dataverseOrigin, authorization, completionAuthorization, completedOn, expectedJobEtag, fetchImpl = fetch }) {
    if (!/^Bearer\s+\S+$/i.test(completionAuthorization || '')) throw new Error('The dedicated Job Card completion identity is unavailable.')
    const meter = completionMeter(records)
    if (!meter) {
        return transitionAllocatedJob({
            jobId, dataverseOrigin, authorization, writeAuthorization: completionAuthorization, expectedJobEtag, fetchImpl,
            currentStatuses: [JOB_STATUS_ALLOCATED, JOB_STATUS_COMPLETION_REVIEW],
            targetStatus: JOB_STATUS_COMPLETE,
            additionalFields: { gr_completeddate: completedOn || new Date().toISOString() },
        })
    }
    const headers = { Authorization: authorization, Accept: 'application/json' }
    const jobResponse = await fetchImpl(
        `${dataverseOrigin}/api/data/v9.2/gr_jobs(${jobId})?$select=gr_jobid,gr_status,statecode,gr_registrationvoid,gr_jobtype,gr_servicetype,_gr_equipment_value`,
        { headers },
    )
    if (!jobResponse.ok) throw new Error('The Job could not be verified for completion.')
    const job = await jobResponse.json()
    const jobEtag = job['@odata.etag'] || jobResponse.headers.get('ETag') || ''
    if (String(job.gr_jobid || '').toLowerCase() !== jobId.toLowerCase() || !validEtag(jobEtag)) throw new Error('The Job version could not be verified for completion.')
    if (expectedJobEtag && jobEtag !== expectedJobEtag) throw new Error('The Job changed after its technician returns were checked.')
    if (job.statecode !== 0 || job.gr_registrationvoid === true) throw new Error('The inactive or void Job cannot be completed from its Job Cards.')
    if (![JOB_STATUS_ALLOCATED, JOB_STATUS_COMPLETION_REVIEW].includes(job.gr_status)) return false
    const equipmentId = String(job._gr_equipment_value || '').toLowerCase()
    if (String(meter.record.sourceJobId).toLowerCase() !== jobId.toLowerCase()
        || !GUID.test(equipmentId) || meter.equipmentId !== equipmentId) {
        throw new Error('The Job Card Job or Equipment no longer matches. Reconcile the Job before completing it.')
    }
    if (job.gr_jobtype === JOB_TYPE_SERVICE && !new Set([122830000, 122830001, 122830002, 122830004]).has(job.gr_servicetype)) {
        throw new Error('Set the Service Type on this Service Job before completing its Job Cards.')
    }

    const equipmentResponse = await fetchImpl(
        `${dataverseOrigin}/api/data/v9.2/gr_equipments(${equipmentId})?$select=gr_equipmentid,gr_currenthourmeter,gr_currenthourmeterrecordeddate`,
        { headers },
    )
    if (!equipmentResponse.ok) throw new Error('The Equipment hour meter could not be verified for completion.')
    const equipment = await equipmentResponse.json()
    const equipmentEtag = equipment['@odata.etag'] || equipmentResponse.headers.get('ETag') || ''
    if (String(equipment.gr_equipmentid || '').toLowerCase() !== equipmentId || !validEtag(equipmentEtag)) throw new Error('The Equipment version could not be verified for completion.')
    const currentDate = equipment.gr_currenthourmeterrecordeddate?.slice(0, 10)
    const advanceEquipment = !currentDate || meter.date >= currentDate
    const approvalReference = [meter.record.reviewId, meter.hours, meter.date, equipmentId].join('|')
    const batch = buildCompletionBatch(jobId, jobEtag, {
        gr_status: JOB_STATUS_COMPLETE,
        gr_completeddate: completedOn || new Date().toISOString(),
        gr_hourmeter: meter.hours,
        gr_hourmeterrecordeddate: meter.date,
        gr_hourmeterreadingtype: HOUR_METER_READING_TYPE_ACTUAL,
        gr_hourmeterapprovalreference: approvalReference,
    }, advanceEquipment ? {
        entityPath: `gr_equipments(${equipmentId})`,
        etag: equipmentEtag,
        fields: { gr_currenthourmeter: meter.hours, gr_currenthourmeterrecordeddate: meter.date },
    } : null)
    const response = await fetchImpl(`${dataverseOrigin}/api/data/v9.2/$batch`, {
        method: 'POST',
        headers: { ...headers, Authorization: completionAuthorization, 'Content-Type': batch.contentType, 'OData-MaxVersion': '4.0', 'OData-Version': '4.0' },
        body: batch.body,
    })
    const body = await response.text()
    const nestedFailure = [...body.matchAll(/HTTP\/1\.1\s+(\d{3})/g)].map((match) => Number(match[1])).find((status) => status >= 400)
    if (response.status === 412 || nestedFailure === 412) throw new Error('The Job or Equipment changed while completion was being saved. Refresh and retry.')
    if (!response.ok || nestedFailure || !/HTTP\/1\.1\s+2\d{2}/.test(body)) throw new Error('Dataverse rejected the Job Card completion transaction. No partial completion was saved.')
    return true
}

function hasCurrentTechnicianOwnership(records, now = Date.now()) {
    return records.some((record) => ['pendingReview', 'reviewed'].includes(record.status)
        || (record.status === 'active' && Date.parse(record.expiresOn) > now))
}

async function transitionAllocatedJob({ jobId, targetStatus, dataverseOrigin, authorization, writeAuthorization = authorization, expectedJobEtag, additionalFields = {}, currentStatuses = [JOB_STATUS_ALLOCATED], fetchImpl = fetch }) {
    if (!dataverseOrigin || !/^Bearer\s+\S+$/i.test(authorization || '')) return false
    for (let attempt = 0; attempt < 2; attempt += 1) {
        const currentResponse = await fetchImpl(
            `${dataverseOrigin}/api/data/v9.2/gr_jobs(${jobId})?$select=gr_jobid,gr_status`,
            { headers: { Authorization: authorization, Accept: 'application/json' } },
        )
        if (!currentResponse.ok) throw new Error('The Job status could not be verified.')
        const current = await currentResponse.json()
        if (String(current.gr_jobid || '').toLowerCase() !== jobId.toLowerCase()) throw new Error('The Job could not be verified.')
        if (!currentStatuses.includes(current.gr_status)) return false
        const etag = current['@odata.etag'] || currentResponse.headers.get('ETag') || ''
        if (!/^(W\/)?"[^"\r\n]+"$/.test(etag)) throw new Error('The Job version could not be verified.')
        if (expectedJobEtag && etag !== expectedJobEtag) throw new Error('The Job changed after its technician returns were checked.')
        const updateResponse = await fetchImpl(`${dataverseOrigin}/api/data/v9.2/gr_jobs(${jobId})`, {
            method: 'PATCH',
            headers: {
                Authorization: writeAuthorization,
                Accept: 'application/json',
                'Content-Type': 'application/json',
                'If-Match': etag,
            },
            body: JSON.stringify({ gr_status: targetStatus, ...additionalFields }),
        })
        if (updateResponse.status === 412) continue
        if (!updateResponse.ok) throw new Error('The Job status could not be updated automatically.')
        return true
    }
    throw new Error('The Job changed while its status was being updated.')
}

async function completeJobAfterAllRequiredCardsProcessed(options) {
    if (!allRequiredJobCardsProcessed(options.records)) return false
    const expected = await readExpectedReturns({ ...options, origin: options.dataverseOrigin })
    if (!expected.items.length || !expected.items.every((item) => ['received', 'withdrawn'].includes(item.state))) return false
    const completionAuthorization = options.completionAuthorization
        || `Bearer ${await (options.acquireCompletionToken || getJobCardCompletionDataverseApplicationToken)({ fetchImpl: options.fetchImpl })}`
    return completeReviewedJob({ ...options, completionAuthorization, expectedJobEtag: expected.jobEtag })
}

async function stageSubmittedServiceEvidence({ jobId, records, dataverseOrigin, authorization, expectedJobEtag, fetchImpl = fetch }) {
    const headers = { Authorization: authorization, Accept: 'application/json' }
    const jobResponse = await fetchImpl(
        `${dataverseOrigin}/api/data/v9.2/gr_jobs(${jobId})?$select=gr_jobid,gr_status,statecode,gr_registrationvoid,gr_jobtype,gr_servicetype,gr_hourmeter,gr_hourmeterrecordeddate,gr_hourmeterapprovalreference,_gr_equipment_value`,
        { headers },
    )
    if (!jobResponse.ok) throw new Error('The Job could not be verified for submitted service evidence.')
    const job = await jobResponse.json()
    const jobEtag = job['@odata.etag'] || jobResponse.headers.get('ETag') || ''
    if (String(job.gr_jobid || '').toLowerCase() !== jobId.toLowerCase() || !validEtag(jobEtag)) throw new Error('The Job version could not be verified for submitted service evidence.')
    if (expectedJobEtag && jobEtag !== expectedJobEtag) throw new Error('The Job changed after its technician returns were checked.')
    const moveToReviewOnly = () => transitionAllocatedJob({
        jobId, dataverseOrigin, authorization, expectedJobEtag: jobEtag, fetchImpl,
        targetStatus: JOB_STATUS_COMPLETION_REVIEW,
    })
    if (job.gr_jobtype !== JOB_TYPE_SERVICE || !PLANNED_SERVICE_TYPES.has(job.gr_servicetype)) {
        return moveToReviewOnly()
    }
    if (job.statecode !== 0 || job.gr_registrationvoid === true) throw new Error('The inactive or void Job cannot accept submitted service evidence.')
    if (![JOB_STATUS_ALLOCATED, JOB_STATUS_COMPLETION_REVIEW].includes(job.gr_status)) return false

    let meter
    try { meter = submittedMeter(records) } catch { return moveToReviewOnly() }
    if (!meter) return moveToReviewOnly()
    const equipmentId = String(job._gr_equipment_value || '').toLowerCase()
    if (String(meter.record.sourceJobId).toLowerCase() !== jobId.toLowerCase()
        || !GUID.test(equipmentId) || meter.equipmentId !== equipmentId) {
        throw new Error('The submitted Job Card Job or Equipment no longer matches. Reconcile the Job before continuing.')
    }
    const existingDate = job.gr_hourmeterrecordeddate?.slice(0, 10)
    const reference = submittedMeterReference(meter)
    if (existingDate && existingDate > meter.date) return moveToReviewOnly()
    if (existingDate === meter.date && job.gr_hourmeter != null && job.gr_hourmeter !== meter.hours) return moveToReviewOnly()

    const equipmentResponse = await fetchImpl(
        `${dataverseOrigin}/api/data/v9.2/gr_equipments(${equipmentId})?$select=gr_equipmentid,gr_currenthourmeter,gr_currenthourmeterrecordeddate`,
        { headers },
    )
    if (!equipmentResponse.ok) throw new Error('The Equipment hour meter could not be verified for submitted service evidence.')
    const equipment = await equipmentResponse.json()
    const equipmentEtag = equipment['@odata.etag'] || equipmentResponse.headers.get('ETag') || ''
    if (String(equipment.gr_equipmentid || '').toLowerCase() !== equipmentId || !validEtag(equipmentEtag)) throw new Error('The Equipment version could not be verified for submitted service evidence.')
    const currentDate = equipment.gr_currenthourmeterrecordeddate?.slice(0, 10)
    const advanceEquipment = !currentDate || meter.date >= currentDate
    const alreadyStaged = job.gr_status === JOB_STATUS_COMPLETION_REVIEW
        && job.gr_hourmeter === meter.hours && existingDate === meter.date
        && job.gr_hourmeterapprovalreference === reference
        && (!advanceEquipment || (equipment.gr_currenthourmeter === meter.hours && currentDate === meter.date))
    if (alreadyStaged) return false

    const batch = buildCompletionBatch(jobId, jobEtag, {
        gr_status: JOB_STATUS_COMPLETION_REVIEW,
        gr_hourmeter: meter.hours,
        gr_hourmeterrecordeddate: meter.date,
        gr_hourmeterreadingtype: HOUR_METER_READING_TYPE_ACTUAL,
        gr_hourmeterapprovalreference: reference,
    }, advanceEquipment ? {
        entityPath: `gr_equipments(${equipmentId})`,
        etag: equipmentEtag,
        fields: { gr_currenthourmeter: meter.hours, gr_currenthourmeterrecordeddate: meter.date },
    } : null)
    const response = await fetchImpl(`${dataverseOrigin}/api/data/v9.2/$batch`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': batch.contentType, 'OData-MaxVersion': '4.0', 'OData-Version': '4.0' },
        body: batch.body,
    })
    const body = await response.text()
    const nestedFailure = [...body.matchAll(/HTTP\/1\.1\s+(\d{3})/g)].map((match) => Number(match[1])).find((status) => status >= 400)
    if (response.status === 412 || nestedFailure === 412) throw new Error('The Job or Equipment changed while submitted service evidence was being saved. Refresh and retry.')
    if (!response.ok || nestedFailure || !/HTTP\/1\.1\s+2\d{2}/.test(body)) throw new Error('Dataverse rejected the submitted service evidence transaction. No partial update was saved.')
    return true
}

async function moveJobToCompletionReviewAfterAllRequiredSubmissions(options) {
    if (!allRequiredTechnicianSubmissionsReceived(options.records)) return false
    const expected = await readExpectedReturns({ ...options, origin: options.dataverseOrigin })
    if (!expected.items.length || !expected.items.every((item) => ['received', 'withdrawn'].includes(item.state))) return false
    return stageSubmittedServiceEvidence({ ...options, expectedJobEtag: expected.jobEtag })
}

async function reconcilePendingCompletionReviews({
    store,
    dataverseOrigin,
    authorization,
    fetchImpl = fetch,
    maxJobs = MAX_PENDING_RECONCILIATION_JOBS,
    acquireMeterToken = getJobCardMeterDataverseApplicationToken,
    acquireCompletionToken = getJobCardCompletionDataverseApplicationToken,
    candidateRecords,
}) {
    // Cursor discovery is independent of office state, so filing a card cannot discard retries.
    const page = candidateRecords ? null : store.listReconciliationPage ? await store.listReconciliationPage(maxJobs) : null
    const pending = candidateRecords || (page ? page.records : await store.listPending(maxJobs + 1))
    const jobIds = [...new Set(pending.map((record) => String(record.sourceJobId || '').trim().toLowerCase()).filter(Boolean))]
    const boundedJobIds = jobIds.slice(0, maxJobs)
    const result = {
        pendingRecords: pending.length,
        jobsChecked: 0,
        eligible: 0,
        movedToCompletionReview: 0,
        completed: 0,
        unchanged: 0,
        failed: 0,
        meterApplied: 0,
        meterFailed: 0,
        truncated: page ? Boolean(page.next) : pending.length > maxJobs || jobIds.length > maxJobs,
    }
    let completionTokenPromise
    const acquireCachedCompletionToken = () => {
        if (!completionTokenPromise) completionTokenPromise = Promise.resolve(acquireCompletionToken({ fetchImpl }))
        return completionTokenPromise
    }
    for (const jobId of boundedJobIds) {
        result.jobsChecked += 1
        try {
            const records = await store.listByJobId(jobId, 501)
            if (!allRequiredTechnicianSubmissionsReceived(records)) {
                result.unchanged += 1
                continue
            }
            result.eligible += 1
            const updated = allRequiredJobCardsProcessed(records)
                ? await completeJobAfterAllRequiredCardsProcessed({
                    jobId, records, dataverseOrigin, authorization, fetchImpl,
                    acquireCompletionToken: acquireCachedCompletionToken,
                })
                : await moveJobToCompletionReviewAfterAllRequiredSubmissions({ jobId, records, dataverseOrigin, authorization, fetchImpl })
            if (updated && allRequiredJobCardsProcessed(records)) result.completed += 1
            else if (updated) result.movedToCompletionReview += 1
            else result.unchanged += 1
        } catch {
            result.failed += 1
        }
    }
    // Resolve at most once per batch and only if there is approved work. A failed credential
    // lookup must not fall back to the caller or prevent ordinary status reconciliation.
    let meterAuthorization
    if (meterApprovalEnabled() && pending.some((record) => record.meterApprovalJson && ['pending', 'failed'].includes(record.meterSyncStatus))) {
        try { meterAuthorization = `Bearer ${await acquireMeterToken({ fetchImpl })}` } catch { /* Count each pending failure below. */ }
    }
    if (meterApprovalEnabled()) for (const record of pending) {
        if (!record.meterApprovalJson || !['pending', 'failed'].includes(record.meterSyncStatus)) continue
        try {
            const status = await syncApprovedMeter({ record, origin: dataverseOrigin, authorization: meterAuthorization, fetchImpl })
            await store.replace({ ...record, meterSyncStatus: status, meterSyncError: '', meterSyncedOn: new Date().toISOString() }, record.etag)
            result.meterApplied += 1
        } catch {
            result.meterFailed += 1
            // Preserve the durable approval and revisit it on the next cursor cycle.
        }
    }
    if (page) await store.saveReconciliationCursor(page.next)
    return result
}

async function returnJobToUnallocatedAfterFinalWithdrawal({ jobId, records, dataverseOrigin, authorization, fetchImpl = fetch }) {
    if (hasCurrentTechnicianOwnership(records)) return false
    return transitionAllocatedJob({ jobId, targetStatus: JOB_STATUS_UNALLOCATED, dataverseOrigin, authorization, fetchImpl })
}

module.exports = {
    allRequiredTechnicianSubmissionsReceived,
    allRequiredJobCardsProcessed,
    moveJobToCompletionReviewAfterAllRequiredSubmissions,
    completeJobAfterAllRequiredCardsProcessed,
    completeReviewedJob,
    stageSubmittedServiceEvidence,
    reconcilePendingCompletionReviews,
    returnJobToUnallocatedAfterFinalWithdrawal,
    _test: {
        allRequiredTechnicianSubmissionsReceived,
        allRequiredJobCardsProcessed,
        completionMeter,
        submittedMeter,
        submittedMeterReference,
        buildCompletionBatch,
        latestTechnicianLifecycles,
        hasCurrentTechnicianOwnership,
        JOB_STATUS_ALLOCATED,
        JOB_STATUS_UNALLOCATED,
        JOB_STATUS_COMPLETION_REVIEW,
        JOB_STATUS_COMPLETE,
        MAX_PENDING_RECONCILIATION_JOBS,
    },
}
