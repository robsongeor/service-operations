import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import {
    COMPLETE_JOB_STATUS,
    classifyProcessedJob,
} from './lib/processedJobCardCompletion.mjs'

const requireApiDependency = createRequire(new URL('../api/package.json', import.meta.url))
const { TableClient } = requireApiDependency('@azure/data-tables')
const { expectedReturns } = requireApiDependency('./services/jobCardExpectedReturns.js')
const GUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const args = new Map(process.argv.slice(2).map((value, index, values) => {
    if (!value.startsWith('--')) return [value, true]
    const next = values[index + 1]
    return [value.slice(2), next && !next.startsWith('--') ? next : true]
}))
const resourceGroup = String(args.get('resource-group') || 'ServiceOperations')
const appName = String(args.get('app-name') || 'ServiceOps')
const mode = String(args.get('mode') || 'plan').toLowerCase()

function fail(message) {
    process.stderr.write(`${message}\n`)
    process.exit(1)
}

if (!['plan', 'apply'].includes(mode)) fail('Mode must be plan or apply.')
if (!/^[A-Za-z0-9._-]+$/.test(resourceGroup) || !/^[A-Za-z0-9._-]+$/.test(appName)) {
    fail('Resource and application names may contain only letters, numbers, dot, underscore and hyphen.')
}

function executeAzureCli(arguments_) {
    const executable = process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : 'az'
    const argumentsWithLauncher = process.platform === 'win32' ? ['/d', '/s', '/c', 'az', ...arguments_] : arguments_
    return execFileSync(executable, argumentsWithLauncher, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function appSettings() {
    try {
        const parsed = JSON.parse(executeAzureCli([
            'staticwebapp', 'appsettings', 'list', '--resource-group', resourceGroup, '--name', appName, '--output', 'json',
        ]))
        const source = parsed?.properties && typeof parsed.properties === 'object' ? parsed.properties : parsed
        return Array.isArray(source) ? Object.fromEntries(source.map((item) => [item.name, item.value])) : source || {}
    } catch {
        fail('The Static Web App settings could not be read with the current Azure CLI session.')
    }
}

function dataverseAccessToken(origin) {
    try {
        const parsed = JSON.parse(executeAzureCli(['account', 'get-access-token', '--resource', origin, '--output', 'json']))
        if (typeof parsed?.accessToken === 'string' && parsed.accessToken) return parsed.accessToken
    } catch { /* Return one redacted error below. */ }
    fail('A delegated Dataverse token could not be obtained with the current Azure CLI session.')
}

async function dataverseRows(origin, token, collection, query) {
    const response = await fetch(`${origin}/api/data/v9.2/${collection}?${query}`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', Prefer: 'odata.maxpagesize=5000' },
    })
    if (!response.ok) fail(`The Dataverse ${collection} audit failed with HTTP ${response.status}.`)
    const body = await response.json()
    if (body['@odata.nextLink']) fail(`The Dataverse ${collection} audit exceeded its bounded page.`)
    return body.value || []
}

async function readJobs(origin, token, jobIds) {
    const jobs = new Map()
    for (let index = 0; index < jobIds.length; index += 20) {
        const batch = jobIds.slice(index, index + 20)
        const query = new URLSearchParams({
            '$select': 'gr_jobid,gr_jobnumber,gr_status,gr_completeddate,statecode,gr_registrationvoid,_gr_mechanic_value',
            '$expand': 'gr_Mechanic($select=gr_name)',
            '$filter': batch.map((id) => `gr_jobid eq ${id}`).join(' or '),
            '$top': '5000',
        })
        for (const job of await dataverseRows(origin, token, 'gr_jobs', query)) jobs.set(String(job.gr_jobid).toLowerCase(), job)
    }
    return jobs
}

async function readAssignments(origin, token, jobIds) {
    const assignments = new Map(jobIds.map((jobId) => [jobId, []]))
    for (let index = 0; index < jobIds.length; index += 20) {
        const batch = jobIds.slice(index, index + 20)
        const query = new URLSearchParams({
            '$select': 'gr_jobassignmentid,_gr_job_value,_gr_mechanic_value,gr_jobcardstatus',
            '$expand': 'gr_Mechanic($select=gr_name)',
            '$filter': `statecode eq 0 and (${batch.map((id) => `_gr_job_value eq ${id}`).join(' or ')})`,
            '$top': '5000',
        })
        for (const assignment of await dataverseRows(origin, token, 'gr_jobassignments', query)) {
            const jobId = String(assignment._gr_job_value || '').toLowerCase()
            if (assignments.has(jobId)) assignments.get(jobId).push(assignment)
        }
    }
    return assignments
}

const settings = appSettings()
const connectionString = String(settings.AZURE_STORAGE_CONNECTION_STRING || '').trim()
if (!connectionString) fail('The authoritative backend has no Job Card storage connection setting.')
const tableName = String(settings.JOB_CARD_TABLE_NAME || 'JobCardRequests').trim()
const table = TableClient.fromConnectionString(connectionString, tableName)
const records = []
for await (const entity of table.listEntities({ queryOptions: { filter: "PartitionKey eq 'job-card'" } })) records.push(entity)

let origin
try {
    const configured = new URL(String(settings.DATAVERSE_URL || settings.VITE_DATAVERSE_URL || '').trim())
    if (configured.protocol !== 'https:') throw new Error('HTTPS required')
    origin = configured.origin
} catch { fail('The authoritative backend has no valid HTTPS Dataverse URL setting.') }

const recordsByJob = new Map()
let invalidSourceJobBindings = 0
for (const record of records) {
    const jobId = String(record.sourceJobId || '').trim().toLowerCase()
    if (!GUID.test(jobId)) { invalidSourceJobBindings += 1; continue }
    const group = recordsByJob.get(jobId) || []
    group.push(record)
    recordsByJob.set(jobId, group)
}
const jobIds = [...recordsByJob.keys()].sort()
const token = dataverseAccessToken(origin)
const jobs = await readJobs(origin, token, jobIds)
const assignments = await readAssignments(origin, token, jobIds)
const outcomes = new Map()
const details = []
const candidates = []

for (const jobId of jobIds) {
    const jobRecords = recordsByJob.get(jobId)
    const job = jobs.get(jobId)
    const roster = job ? expectedReturns(job, assignments.get(jobId) || [], jobRecords) : []
    const classification = classifyProcessedJob({ job, records: jobRecords, expectedReturns: roster })
    outcomes.set(classification.outcome, (outcomes.get(classification.outcome) || 0) + 1)
    if (classification.outcome === 'eligible') {
        candidates.push({
            jobId,
            jobNumber: String(job.gr_jobnumber || ''),
            priorStatus: job.gr_status,
            priorCompletedDate: job.gr_completeddate || null,
            completedOn: classification.completedOn,
            reviewIds: classification.reviewIds,
            jobEtag: job['@odata.etag'],
        })
    } else if (classification.outcome !== 'not-all-current-cards-processed') {
        details.push({
            jobId,
            jobNumber: String(job?.gr_jobnumber || jobRecords.find((record) => record.jobNumber)?.jobNumber || ''),
            ...classification,
        })
    }
}
candidates.sort((left, right) => left.jobId.localeCompare(right.jobId))
details.sort((left, right) => left.jobId.localeCompare(right.jobId))
const fingerprint = createHash('sha256').update(JSON.stringify({
    policy: 'latest-required-lifecycles-explicitly-processed|meter-settled|roster-reconciled|allocated-or-completion-review|etag-bound',
    candidates,
})).digest('hex')
const summary = {
    mode,
    source: `${resourceGroup}/${appName}/${tableName}`,
    policy: 'Every latest required Job Card is explicitly Processed in GreenTree; submitted meter work is applied or superseded; current technician roster is received or withdrawn; only With Technician or Completion Review Jobs are changed.',
    sourceRecords: records.length,
    processedCards: records.filter((record) => record.status === 'reviewed' && record.officeStatus === 'processedInGreenTree').length,
    validSourceJobs: jobIds.length,
    dataverseJobsFound: jobs.size,
    invalidSourceJobBindings,
    outcomes: Object.fromEntries([...outcomes.entries()].sort()),
    candidates: candidates.map(({ jobEtag, ...candidate }) => candidate),
    exceptions: details,
    planFingerprint: fingerprint,
    mutationsPerformed: false,
}

if (mode === 'plan') {
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
    process.exit(0)
}
if (args.get('confirm-production-backfill') !== true) fail('Apply requires --confirm-production-backfill.')
if (String(args.get('confirm-plan') || '') !== fingerprint) fail('Apply requires the exact current --confirm-plan fingerprint.')
const backupPath = resolve(String(args.get('backup') || ''))
if (!args.get('backup') || existsSync(backupPath)) fail('Apply requires a new backup path in an existing protected directory.')
writeFileSync(backupPath, `${JSON.stringify({ capturedUtc: new Date().toISOString(), source: summary.source, planFingerprint: fingerprint, candidates }, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' })

let applied = 0
for (const candidate of candidates) {
    const response = await fetch(`${origin}/api/data/v9.2/gr_jobs(${candidate.jobId})`, {
        method: 'PATCH',
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'If-Match': candidate.jobEtag,
        },
        body: JSON.stringify({ gr_status: COMPLETE_JOB_STATUS, gr_completeddate: candidate.completedOn }),
    })
    if (response.status === 412) fail(`Backfill stopped after ${applied} updates because Job ${candidate.jobNumber || candidate.jobId} changed. Re-plan before continuing.`)
    if (!response.ok) fail(`Backfill stopped after ${applied} updates because Job ${candidate.jobNumber || candidate.jobId} returned HTTP ${response.status}.`)
    applied += 1
}

const verified = await readJobs(origin, token, candidates.map((candidate) => candidate.jobId))
const mismatches = candidates.filter((candidate) => {
    const job = verified.get(candidate.jobId)
    return !job || job.gr_status !== COMPLETE_JOB_STATUS || !String(job.gr_completeddate || '').startsWith(candidate.completedOn.slice(0, 10))
})
if (mismatches.length) fail(`Backfill applied ${applied} updates but ${mismatches.length} verification mismatch(es) remain. Use the backup before any repair.`)
process.stdout.write(`${JSON.stringify({ ...summary, candidates: summary.candidates, mutationsPerformed: true, applied, verified: applied, backupPath }, null, 2)}\n`)
