import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const requireApiDependency = createRequire(new URL('../api/package.json', import.meta.url))
const { TableClient } = requireApiDependency('@azure/data-tables')

const GUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const args = new Map(process.argv.slice(2).map((value, index, values) => {
    if (!value.startsWith('--')) return [value, true]
    const next = values[index + 1]
    return [value.slice(2), next && !next.startsWith('--') ? next : true]
}))

const resourceGroup = String(args.get('resource-group') || 'ServiceOperations')
const appName = String(args.get('app-name') || 'ServiceOps')
const mode = String(args.get('mode') || 'plan').toLowerCase()
if (!['plan', 'apply'].includes(mode)) failEarly('Mode must be plan or apply.')
if (!/^[A-Za-z0-9._-]+$/.test(resourceGroup) || !/^[A-Za-z0-9._-]+$/.test(appName)) {
    process.stderr.write('Resource and application names may contain only letters, numbers, dot, underscore and hyphen.\n')
    process.exit(1)
}

function failEarly(message) {
    process.stderr.write(`${message}\n`)
    process.exit(1)
}

function fail(message) {
    process.stderr.write(`${message}\n`)
    process.exit(1)
}

function executeAzureCli(arguments_) {
    const executable = process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : 'az'
    const argumentsWithLauncher = process.platform === 'win32'
        ? ['/d', '/s', '/c', 'az', ...arguments_]
        : arguments_
    return execFileSync(executable, argumentsWithLauncher, {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
    })
}

function appSettings() {
    let parsed
    try {
        const output = executeAzureCli([
            'staticwebapp', 'appsettings', 'list',
            '--resource-group', resourceGroup,
            '--name', appName,
            '--output', 'json',
        ])
        parsed = JSON.parse(output)
    } catch {
        fail('The Static Web App settings could not be read with the current Azure CLI session.')
    }
    const source = parsed?.properties && typeof parsed.properties === 'object' ? parsed.properties : parsed
    if (Array.isArray(source)) return Object.fromEntries(source.map((item) => [item.name, item.value]))
    return source || {}
}

function dataverseAccessToken(origin) {
    try {
        const output = executeAzureCli([
            'account', 'get-access-token',
            '--resource', origin,
            '--output', 'json',
        ])
        const token = JSON.parse(output)?.accessToken
        if (typeof token === 'string' && token) return token
    } catch {
        // A single redacted failure is returned below; never print the CLI response or token.
    }
    fail('A delegated Dataverse token could not be obtained with the current Azure CLI session.')
}

async function readJobs(origin, token, jobIds) {
    const jobs = new Map()
    for (let index = 0; index < jobIds.length; index += 20) {
        const filter = jobIds.slice(index, index + 20).map((id) => `gr_jobid eq ${id}`).join(' or ')
        const query = new URLSearchParams({
            '$select': 'gr_jobid,gr_jobnumber,gr_status,statecode,gr_registrationvoid,gr_hourmeter,gr_hourmeterreadingtype,gr_hourmeterrecordeddate,gr_hourmeterapprovalreference,_gr_equipment_value',
            '$filter': filter,
            '$expand': 'gr_Equipment($select=gr_equipmentid,gr_fleet,gr_serial,gr_make,gr_model)',
        })
        const response = await fetch(`${origin}/api/data/v9.2/gr_jobs?${query}`, {
            headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        })
        if (!response.ok) fail(`The Dataverse Job audit failed with HTTP ${response.status}.`)
        const body = await response.json()
        for (const job of body.value || []) jobs.set(String(job.gr_jobid || '').toLowerCase(), job)
    }
    return jobs
}

async function readJobsByNumbers(origin, token, jobNumbers) {
    if (!jobNumbers.length) return []
    const filter = jobNumbers.map((number) => `gr_jobnumber eq '${String(number).replaceAll("'", "''")}'`).join(' or ')
    const query = new URLSearchParams({
        '$select': 'gr_jobid,gr_jobnumber,_gr_equipment_value',
        '$filter': filter,
        '$expand': 'gr_Equipment($select=gr_equipmentid,gr_fleet,gr_serial,gr_make,gr_model)',
    })
    const response = await fetch(`${origin}/api/data/v9.2/gr_jobs?${query}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    })
    if (!response.ok) fail(`The Dataverse Job-number reconciliation audit failed with HTTP ${response.status}.`)
    return (await response.json()).value || []
}

function dateOnly(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return ''
    const date = new Date(`${value}T00:00:00Z`)
    return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : ''
}

function submittedDate(record) {
    if (typeof record.submittedOn !== 'string') return ''
    const match = record.submittedOn.match(/^\d{4}-\d{2}-\d{2}/)
    return match ? dateOnly(match[0]) : ''
}

function processingActorId(record) {
    const direct = [record.outcomeByUserId, record.reviewedByUserId, record.officeActionByUserId]
        .find((value) => GUID.test(String(value || '')))
    if (direct) return String(direct).toLowerCase()
    try {
        const activities = JSON.parse(record.officeActivitiesJson || '[]')
        const activity = [...activities].reverse().find((item) => item?.action === 'completeGreenTreeProcessing')
        return GUID.test(String(activity?.actor?.userId || '')) ? String(activity.actor.userId).toLowerCase() : ''
    } catch {
        return ''
    }
}

function safeInteger(value) {
    return Number.isSafeInteger(value) && value >= 0 && value <= 2147483647
}

function effectiveDate(record) {
    return dateOnly(record.hourMeterRecordedDate) || submittedDate(record)
}

function processingActor(record) {
    const userId = processingActorId(record)
    let activityActor
    try {
        const activities = JSON.parse(record.officeActivitiesJson || '[]')
        activityActor = [...activities].reverse().find((item) => item?.action === 'completeGreenTreeProcessing')?.actor
    } catch { activityActor = undefined }
    return {
        userId,
        displayName: String(record.outcomeByDisplayName || record.officeActionByName || activityActor?.displayName || 'Historical office processor').slice(0, 200),
        email: String(record.outcomeByEmail || record.officeActionByEmail || activityActor?.email || '').slice(0, 320),
    }
}

function approvalReference(record) {
    return [record.reviewId, record.hourMeter, effectiveDate(record), record.equipmentId].join('|')
}

function cleanTableEntity(record) {
    return Object.fromEntries(Object.entries(record).filter(([key, value]) => !['etag', 'timestamp'].includes(key) && value !== undefined))
}

const settings = appSettings()
const connectionString = String(settings.AZURE_STORAGE_CONNECTION_STRING || '').trim()
if (!connectionString) fail('The authoritative backend has no Job Card storage connection setting.')
const tableName = String(settings.JOB_CARD_TABLE_NAME || 'JobCardRequests').trim()
const table = TableClient.fromConnectionString(connectionString, tableName)
const records = []
for await (const entity of table.listEntities({
    queryOptions: { filter: "PartitionKey eq 'job-card' and status eq 'reviewed'" },
})) records.push(entity)

const processed = records.filter((record) => record.officeStatus === 'processedInGreenTree')
const withHours = processed.filter((record) => safeInteger(record.hourMeter))
const withExistingDate = withHours.filter((record) => Boolean(dateOnly(record.hourMeterRecordedDate)))
const withSubmittedFallbackDate = withHours.filter((record) => !dateOnly(record.hourMeterRecordedDate) && Boolean(submittedDate(record)))
const withBindings = withHours.filter((record) => GUID.test(String(record.reviewId || ''))
    && GUID.test(String(record.sourceJobId || '')) && GUID.test(String(record.equipmentId || '')))
const withActor = withHours.filter((record) => Boolean(processingActorId(record)))
const withSavedProcessing = withHours.filter((record) => typeof record.meterApprovalJson === 'string' && record.meterApprovalJson.trim())
const byJob = new Map()
for (const record of withHours) {
    const key = String(record.sourceJobId || '').toLowerCase()
    if (!key) continue
    byJob.set(key, (byJob.get(key) || 0) + 1)
}
const duplicateJobCards = [...byJob.values()].filter((count) => count > 1).reduce((total, count) => total + count, 0)
const duplicateJobs = [...byJob.values()].filter((count) => count > 1).length
let dataverseOrigin
try {
    const configured = new URL(String(settings.DATAVERSE_URL || settings.VITE_DATAVERSE_URL || '').trim())
    if (configured.protocol !== 'https:') throw new Error('Dataverse must use HTTPS.')
    dataverseOrigin = configured.origin
} catch {
    fail('The authoritative backend has no valid HTTPS Dataverse URL setting.')
}
const boundJobIds = [...new Set(withHours.filter((record) => GUID.test(String(record.sourceJobId || '')))
    .map((record) => String(record.sourceJobId).toLowerCase()))]
const dataverseAccessTokenValue = dataverseAccessToken(dataverseOrigin)
const jobs = await readJobs(dataverseOrigin, dataverseAccessTokenValue, boundJobIds)
const dataverseClassification = {
    eligibleBeforeDuplicateResolution: 0,
    alreadySameReadingAndDate: 0,
    newerJobReading: 0,
    sameDateConflict: 0,
    changedEquipment: 0,
    inactiveVoidOrUnknownStatus: 0,
    operationallyComplete: 0,
    missingJob: 0,
}
for (const record of withBindings) {
    const job = jobs.get(String(record.sourceJobId).toLowerCase())
    if (!job) { dataverseClassification.missingJob++; continue }
    if (String(job._gr_equipment_value || '').toLowerCase() !== String(record.equipmentId).toLowerCase()) {
        dataverseClassification.changedEquipment++
        continue
    }
    if (job.statecode !== 0 || job.gr_registrationvoid === true || !Number.isInteger(job.gr_status)) {
        dataverseClassification.inactiveVoidOrUnknownStatus++
        continue
    }
    if (job.gr_status === 122830003) { dataverseClassification.operationallyComplete++; continue }
    const effectiveDate = dateOnly(record.hourMeterRecordedDate) || submittedDate(record)
    const currentDate = dateOnly(String(job.gr_hourmeterrecordeddate || '').slice(0, 10))
    if (currentDate && currentDate > effectiveDate) { dataverseClassification.newerJobReading++; continue }
    if (currentDate === effectiveDate && job.gr_hourmeter != null) {
        if (job.gr_hourmeter === record.hourMeter) dataverseClassification.alreadySameReadingAndDate++
        else dataverseClassification.sameDateConflict++
        continue
    }
    dataverseClassification.eligibleBeforeDuplicateResolution++
}
const planMaterial = withHours.map((record) => ({
    reviewId: String(record.reviewId || '').toLowerCase(),
    sourceJobId: String(record.sourceJobId || '').toLowerCase(),
    equipmentId: String(record.equipmentId || '').toLowerCase(),
    hours: record.hourMeter,
    recordedDate: dateOnly(record.hourMeterRecordedDate),
    submittedDate: submittedDate(record),
    actorId: processingActorId(record),
})).sort((left, right) => left.reviewId.localeCompare(right.reviewId))

const groupedCandidates = new Map()
for (const record of withBindings) {
    const key = String(record.sourceJobId).toLowerCase()
    const group = groupedCandidates.get(key) || []
    group.push(record)
    groupedCandidates.set(key, group)
}
const selectedCards = [...groupedCandidates.values()].map((group) => [...group].sort((left, right) =>
    effectiveDate(right).localeCompare(effectiveDate(left))
    || String(right.submittedOn || '').localeCompare(String(left.submittedOn || ''))
    || String(right.reviewId).localeCompare(String(left.reviewId)))[0])
const migrationCandidates = selectedCards.map((record) => ({ record, job: jobs.get(String(record.sourceJobId).toLowerCase()) }))
    .filter(({ record, job }) => job
        && String(job._gr_equipment_value || '').toLowerCase() === String(record.equipmentId).toLowerCase()
        && job.statecode === 0 && job.gr_registrationvoid !== true && Number.isInteger(job.gr_status)
        && (!dateOnly(String(job.gr_hourmeterrecordeddate || '').slice(0, 10))
            || dateOnly(String(job.gr_hourmeterrecordeddate || '').slice(0, 10)) <= effectiveDate(record))
        && !(dateOnly(String(job.gr_hourmeterrecordeddate || '').slice(0, 10)) === effectiveDate(record)
            && job.gr_hourmeter != null && job.gr_hourmeter !== record.hourMeter))
const migrationPlanMaterial = migrationCandidates.map(({ record, job }) => ({
    reviewId: String(record.reviewId).toLowerCase(),
    sourceJobId: String(record.sourceJobId).toLowerCase(),
    equipmentId: String(record.equipmentId).toLowerCase(),
    hours: record.hourMeter,
    recordedDate: effectiveDate(record),
    dateSource: dateOnly(record.hourMeterRecordedDate) ? 'submitted-reading-date' : 'submission-date-fallback',
    processingActorId: processingActorId(record),
    tableEtag: record.etag,
    jobEtag: job['@odata.etag'],
    priorJob: {
        hourMeter: job.gr_hourmeter ?? null,
        recordedDate: job.gr_hourmeterrecordeddate ?? null,
        readingType: job.gr_hourmeterreadingtype ?? null,
        approvalReference: job.gr_hourmeterapprovalreference ?? null,
    },
})).sort((left, right) => left.reviewId.localeCompare(right.reviewId))
const migrationPlanFingerprint = createHash('sha256').update(JSON.stringify({
    policy: 'latest-card-per-job|explicit-date-else-submission-date|include-complete|actual',
    candidates: migrationPlanMaterial,
})).digest('hex')

const missingJobCards = selectedCards.filter((record) => GUID.test(String(record.equipmentId || ''))
    && !jobs.has(String(record.sourceJobId).toLowerCase()))
const alternateJobs = await readJobsByNumbers(dataverseOrigin, dataverseAccessTokenValue,
    missingJobCards.map((record) => String(record.jobNumber || '')).filter(Boolean))

const reconciliation = {
    missingEquipmentBindings: withHours.filter((record) => !GUID.test(String(record.equipmentId || ''))).map((record) => ({
        jobNumber: String(record.jobNumber || ''),
        reviewId: String(record.reviewId || ''),
        sourceJobId: String(record.sourceJobId || ''),
        submittedHours: record.hourMeter,
        effectiveDate: effectiveDate(record),
        equipment: String(record.equipmentDisplayName || record.equipmentName || ''),
        currentJobFound: jobs.has(String(record.sourceJobId).toLowerCase()),
        currentJobEquipmentId: String(jobs.get(String(record.sourceJobId).toLowerCase())?._gr_equipment_value || ''),
        currentJobEquipment: jobs.get(String(record.sourceJobId).toLowerCase())?.gr_Equipment
            ? [jobs.get(String(record.sourceJobId).toLowerCase()).gr_Equipment.gr_fleet,
                jobs.get(String(record.sourceJobId).toLowerCase()).gr_Equipment.gr_make,
                jobs.get(String(record.sourceJobId).toLowerCase()).gr_Equipment.gr_model,
                jobs.get(String(record.sourceJobId).toLowerCase()).gr_Equipment.gr_serial].filter(Boolean).join(' · ')
            : '',
    })),
    missingJobs: missingJobCards.map((record) => ({
        jobNumber: String(record.jobNumber || ''),
        reviewId: String(record.reviewId || ''),
        sourceJobId: String(record.sourceJobId || ''),
        equipmentId: String(record.equipmentId || ''),
        submittedHours: record.hourMeter,
        effectiveDate: effectiveDate(record),
        alternateJobNumberMatches: alternateJobs.filter((job) => job.gr_jobnumber === record.jobNumber).map((job) => ({
            jobId: job.gr_jobid,
            equipmentId: job._gr_equipment_value || '',
            equipment: job.gr_Equipment
                ? [job.gr_Equipment.gr_fleet, job.gr_Equipment.gr_make, job.gr_Equipment.gr_model, job.gr_Equipment.gr_serial].filter(Boolean).join(' · ')
                : '',
        })),
    })),
}

const summary = {
    mode,
    source: `${resourceGroup}/${appName}/${tableName}`,
    reviewedCards: records.length,
    processedInGreenTreeCards: processed.length,
    processedCardsWithWholeHours: withHours.length,
    processedCardsWithoutHours: processed.length - withHours.length,
    withExistingMeterRecordedDate: withExistingDate.length,
    missingMeterDateButHasSubmittedDate: withSubmittedFallbackDate.length,
    missingBothMeterAndSubmittedDate: withHours.length - withExistingDate.length - withSubmittedFallbackDate.length,
    withValidReviewJobEquipmentBindings: withBindings.length,
    missingReviewId: withHours.filter((record) => !GUID.test(String(record.reviewId || ''))).length,
    missingSourceJobId: withHours.filter((record) => !GUID.test(String(record.sourceJobId || ''))).length,
    missingEquipmentId: withHours.filter((record) => !GUID.test(String(record.equipmentId || ''))).length,
    withRecoverableProcessingActor: withActor.length,
    alreadyHasSavedMeterProcessingEvidence: withSavedProcessing.length,
    uniqueSourceJobsWithHours: byJob.size,
    sourceJobsWithMultipleProcessedCards: duplicateJobs,
    processedCardsOnDuplicatedSourceJobs: duplicateJobCards,
    dataverseJobsRequested: boundJobIds.length,
    dataverseJobsFound: jobs.size,
    dataverseClassification,
    planFingerprint: createHash('sha256').update(JSON.stringify(planMaterial)).digest('hex'),
    migrationPlan: {
        policy: 'latest card per Job; explicit reading date else submission date; include operationally Complete Jobs; write Actual',
        selectedCards: migrationCandidates.length,
        explicitReadingDates: migrationCandidates.filter(({ record }) => Boolean(dateOnly(record.hourMeterRecordedDate))).length,
        submissionDateFallbacks: migrationCandidates.filter(({ record }) => !dateOnly(record.hourMeterRecordedDate)).length,
        operationallyCompleteJobs: migrationCandidates.filter(({ job }) => job.gr_status === 122830003).length,
        discardedDuplicateCards: withBindings.length - selectedCards.length,
        fingerprint: migrationPlanFingerprint,
    },
    reconciliation,
    mutationsPerformed: false,
}
if (mode === 'plan') {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
    process.exit(0)
}

if (args.get('confirm-production-backfill') !== true) fail('Apply requires --confirm-production-backfill.')
if (String(args.get('confirm-plan') || '') !== migrationPlanFingerprint) fail('Apply requires the exact current --confirm-plan fingerprint.')
const backupPath = resolve(String(args.get('backup') || ''))
if (!args.get('backup') || existsSync(backupPath)) fail('Apply requires a new backup path in an existing protected directory.')
const backup = {
    capturedUtc: new Date().toISOString(),
    source: summary.source,
    migrationPlanFingerprint,
    policy: summary.migrationPlan.policy,
    records: migrationCandidates.map(({ record, job }) => ({
        reviewId: record.reviewId,
        sourceJobId: record.sourceJobId,
        tableRowKey: record.rowKey,
        tableEtag: record.etag,
        priorAzureMeterFields: {
            meterApprovalJson: record.meterApprovalJson ?? null,
            meterSyncStatus: record.meterSyncStatus ?? null,
            meterSyncError: record.meterSyncError ?? null,
            meterSyncedOn: record.meterSyncedOn ?? null,
        },
        jobEtag: job['@odata.etag'],
        priorJob: migrationPlanMaterial.find((item) => item.reviewId === String(record.reviewId).toLowerCase())?.priorJob,
    })),
}
try { writeFileSync(backupPath, `${JSON.stringify(backup, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' }) }
catch { fail('The rollback snapshot could not be created; no migration writes were attempted.') }

let applied = 0
for (const { record, job } of migrationCandidates) {
    const actor = processingActor(record)
    const recordedDate = effectiveDate(record)
    const approval = {
        reviewId: record.reviewId,
        jobId: record.sourceJobId,
        equipmentId: record.equipmentId,
        hours: record.hourMeter,
        recordedDate,
        approvedOn: record.outcomeOn || record.reviewedOn || record.officeActionOn || record.submittedOn,
        approvedBy: actor,
        exceptionReason: dateOnly(record.hourMeterRecordedDate) ? '' : 'Historical backfill: reading date derived from the Job Card submission date.',
    }
    const pendingEntity = cleanTableEntity({
        ...record,
        meterApprovalJson: JSON.stringify(approval),
        meterSyncStatus: 'pending',
        meterSyncError: '',
    })
    let pendingResponse
    try { pendingResponse = await table.updateEntity(pendingEntity, 'Replace', { etag: record.etag }) }
    catch { fail(`Backfill stopped after ${applied} applied rows because a Job Card changed. Use the backup and re-plan.`) }

    const jobUrl = `${dataverseOrigin}/api/data/v9.2/gr_jobs(${record.sourceJobId})`
    const update = await fetch(jobUrl, {
        method: 'PATCH',
        headers: {
            Authorization: `Bearer ${dataverseAccessTokenValue}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'If-Match': job['@odata.etag'],
        },
        body: JSON.stringify({
            gr_hourmeter: record.hourMeter,
            gr_hourmeterrecordeddate: recordedDate,
            gr_hourmeterreadingtype: 122830000,
            gr_hourmeterapprovalreference: approvalReference(record),
        }),
    })
    if (!update.ok) {
        try { await table.updateEntity(cleanTableEntity(record), 'Replace', { etag: pendingResponse.etag }) }
        catch { /* The pending evidence is intentionally retained if exact rollback cannot be proved. */ }
        fail(`Backfill stopped after ${applied} applied rows because Dataverse returned HTTP ${update.status}. Use the backup and re-plan.`)
    }
    const verifiedResponse = await fetch(`${jobUrl}?$select=gr_hourmeter,gr_hourmeterrecordeddate,gr_hourmeterreadingtype,gr_hourmeterapprovalreference`, {
        headers: { Authorization: `Bearer ${dataverseAccessTokenValue}`, Accept: 'application/json' },
    })
    const verified = verifiedResponse.ok ? await verifiedResponse.json() : null
    if (!verified || verified.gr_hourmeter !== record.hourMeter
        || dateOnly(String(verified.gr_hourmeterrecordeddate || '').slice(0, 10)) !== recordedDate
        || verified.gr_hourmeterreadingtype !== 122830000
        || verified.gr_hourmeterapprovalreference !== approvalReference(record)) {
        fail(`Backfill stopped after ${applied} applied rows because the Dataverse write could not be verified. Use the backup and re-plan.`)
    }
    try {
        await table.updateEntity(cleanTableEntity({
            ...pendingEntity,
            meterSyncStatus: 'applied',
            meterSyncError: '',
            meterSyncedOn: new Date().toISOString(),
        }), 'Replace', { etag: pendingResponse.etag })
    } catch {
        fail(`Backfill stopped after ${applied + 1} Job writes because its Azure applied status could not be saved. The pending evidence is retry-safe.`)
    }
    applied++
}

process.stdout.write(`${JSON.stringify({
    mode: 'apply',
    migrationPlanFingerprint,
    backupPath,
    applied,
    failed: 0,
    reconciliation,
    mutationsPerformed: true,
}, null, 2)}\n`)
