import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import {
    COMPLETE_JOB_STATUS,
    PLANNED_SERVICE_TYPES,
    SERVICE_JOB_TYPE,
    approvalReference,
    assessHistoricalServiceCompletion,
    dateOnly,
    summarizeLabour,
} from './lib/historicalServiceCompletion.mjs'

const repositoryRoot = path.resolve(import.meta.dirname, '..')
const DEFAULT_OUTPUT_DIRECTORY = path.join(repositoryRoot, 'outputs', 'historical-service-completion-audit')
const SMR_PATTERN = /\bSMR\b(?:\s+(?:reading|meter))?\s*(?:(?:is|was|of)\s*)?(?:[:=#-]\s*)?([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,9})(?:\.([0-9]+))?\s*(?:hours?|hrs?|hr|h)?\b/gi
const SERVICE_TYPE_LABELS = new Map([[122830000, 'A Service'], [122830001, 'B Service'], [122830002, 'C Service']])
const STATUS_LABELS = new Map([[122830000, 'With Technician'], [122830001, 'Staging'], [122830002, 'Action Required'], [122830003, 'Complete'], [122830004, 'Completion Review'], [122830005, 'Staging (legacy)']])

const argumentsByName = new Map()
for (let index = 2; index < process.argv.length; index += 1) {
    const value = process.argv[index]
    if (!value.startsWith('--')) continue
    const next = process.argv[index + 1]
    argumentsByName.set(value.slice(2), next && !next.startsWith('--') ? process.argv[++index] : true)
}
const mode = String(argumentsByName.get('mode') || 'plan').toLowerCase()
const jobNumberFilter = String(argumentsByName.get('job-number') || '').trim().toUpperCase()
const minimumWorkDate = String(argumentsByName.get('minimum-work-date') || '2026-10-20')
const maximumWorkDate = String(argumentsByName.get('maximum-work-date') || new Date().toISOString().slice(0, 10))
const outputDirectory = path.resolve(String(argumentsByName.get('output-directory') || DEFAULT_OUTPUT_DIRECTORY))
const approvedFingerprint = String(argumentsByName.get('approve-fingerprint') || '').trim().toLowerCase()
const approvedCount = Number(argumentsByName.get('approve-count'))
const maximumUpdates = Number(argumentsByName.get('maximum-updates') || 100)
const readIdentity = String(argumentsByName.get('read-identity') || 'application').trim().toLowerCase()
if (!['plan', 'apply'].includes(mode)) fail('Mode must be plan or apply.')
if (!['application', 'delegated'].includes(readIdentity)) fail('Read identity must be application or delegated.')
if (!Number.isSafeInteger(maximumUpdates) || maximumUpdates < 1 || maximumUpdates > 100) fail('Maximum updates must be a whole number from 1 to 100.')
if (!dateOnly(minimumWorkDate) || !dateOnly(maximumWorkDate) || minimumWorkDate > maximumWorkDate) fail('The work-date boundary is invalid.')

function fail(message) {
    process.stderr.write(`${message}\n`)
    process.exit(1)
}

async function loadEnvironment() {
    for (const name of ['.env', '.env.local', '.env.development.local']) {
        try {
            const text = await readFile(path.join(repositoryRoot, name), 'utf8')
            for (const line of text.split(/\r?\n/)) {
                const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/)
                if (!match || process.env[match[1]]) continue
                process.env[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2')
            }
        } catch (error) { if (error?.code !== 'ENOENT') throw error }
    }
}

function requiredEnvironment(name) {
    const value = String(process.env[name] || '').trim()
    if (!value) fail(`${name} is not configured.`)
    return value
}

async function acquireApplicationToken() {
    const origin = new URL(requiredEnvironment('DATAVERSE_URL')).origin
    const response = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(requiredEnvironment('DATAVERSE_TENANT_ID'))}/oauth2/v2.0/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({
            grant_type: 'client_credentials', client_id: requiredEnvironment('DATAVERSE_CLIENT_ID'),
            client_secret: requiredEnvironment('DATAVERSE_CLIENT_SECRET'), scope: `${origin}/.default`,
        }),
    })
    if (!response.ok) fail(`Dataverse application sign-in failed (${response.status}).`)
    const body = await response.json()
    if (!body.access_token) fail('Dataverse application sign-in returned no token.')
    return { origin, token: body.access_token }
}

function acquireDelegatedToken(origin) {
    const executable = process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : 'az'
    const cliArguments = ['account', 'get-access-token', '--resource', origin, '--output', 'json']
    const launcherArguments = process.platform === 'win32' ? ['/d', '/s', '/c', 'az', ...cliArguments] : cliArguments
    try {
        const output = execFileSync(executable, launcherArguments, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
        const token = JSON.parse(output)?.accessToken
        if (typeof token === 'string' && token) return token
    } catch { /* One redacted error is returned below. */ }
    fail('A delegated Dataverse token could not be obtained from the current Azure CLI session.')
}

async function fetchAll(url, token, label) {
    const rows = []
    let next = url
    while (next) {
        const response = await fetch(next, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', Prefer: 'odata.maxpagesize=5000' } })
        if (!response.ok) fail(`Dataverse ${label} read failed (${response.status}).`)
        const body = await response.json()
        rows.push(...(body.value || []))
        next = body['@odata.nextLink'] || ''
    }
    return rows
}

async function readJobs(origin, token) {
    const url = new URL('/api/data/v9.2/gr_jobs', origin)
    url.searchParams.set('$select', 'gr_jobid,createdon,gr_jobnumber,gr_jobtype,gr_servicetype,gr_status,statecode,gr_registrationvoid,gr_completeddate,gr_hourmeter,gr_hourmeterrecordeddate,gr_hourmeterreadingtype,gr_hourmeterapprovalreference,gr_greentreestatus,_gr_equipment_value')
    const serviceTypes = [...PLANNED_SERVICE_TYPES].map((value) => `gr_servicetype eq ${value}`).join(' or ')
    const exactJob = jobNumberFilter ? ` and gr_jobnumber eq '${jobNumberFilter.replaceAll("'", "''")}'` : ''
    url.searchParams.set('$filter', `statecode eq 0 and gr_registrationvoid ne true and gr_jobtype eq ${SERVICE_JOB_TYPE} and (${serviceTypes}) and gr_status ne ${COMPLETE_JOB_STATUS} and gr_jobnumber ne null and _gr_equipment_value ne null and gr_hourmeter ne null and (gr_greentreestatus eq 'closed' or gr_greentreestatus eq 'finalised')${exactJob}`)
    url.searchParams.set('$expand', 'gr_Equipment($select=gr_equipmentid,gr_fleet,gr_serial,gr_make,gr_model)')
    url.searchParams.set('$orderby', 'gr_jobnumber asc')
    return fetchAll(url.toString(), token, 'Job')
}

function batches(values, size) {
    const groups = []
    for (let index = 0; index < values.length; index += size) groups.push(values.slice(index, index + size))
    return groups
}

async function readLabour(origin, token, jobNumbers) {
    const rows = []
    for (const batch of batches(jobNumbers, 15)) {
        const url = new URL('/api/data/v9.2/gr_greentreejoblabours', origin)
        const jobs = batch.map((value) => `gr_jobnumber eq '${value.replaceAll("'", "''")}'`).join(' or ')
        url.searchParams.set('$select', 'gr_jobnumber,gr_totalhours,gr_firstworkdate,gr_latestworkdate,gr_haslabour,statecode')
        url.searchParams.set('$filter', `statecode eq 0 and gr_haslabour eq true and (${jobs})`)
        rows.push(...await fetchAll(url.toString(), token, 'GreenTree labour'))
    }
    return rows
}

function decodeXml(value) {
    return String(value || '').replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1')
        .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCodePoint(Number.parseInt(code, 16)))
        .replace(/&#([0-9]+);/g, (_match, code) => String.fromCodePoint(Number.parseInt(code, 10)))
        .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"')
        .replaceAll('&apos;', "'").replaceAll('&amp;', '&').trim()
}

function greenTreeRecords(body) {
    const trimmed = body.trim()
    if (!trimmed) return []
    if (trimmed.startsWith('<')) return [...trimmed.matchAll(/<JCJob(?:\s[^>]*)?>([\s\S]*?)<\/JCJob>/gi)].map((jobMatch) => {
        const record = {}
        for (const match of jobMatch[1].matchAll(/<([A-Za-z0-9_]+)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g)) record[match[1]] = decodeXml(match[2])
        return record
    })
    const parsed = JSON.parse(trimmed)
    const envelope = Array.isArray(parsed) ? parsed[0] : parsed
    return Array.isArray(envelope?.JCJobs) ? envelope.JCJobs : []
}

function stringLeaves(value, prefix = '') {
    if (typeof value === 'string') return [{ path: prefix, value }]
    if (!value || typeof value !== 'object') return []
    return Object.entries(value).flatMap(([key, child]) => stringLeaves(child, prefix ? `${prefix}.${key}` : key))
}

function extractSmr(record) {
    const matches = []
    for (const leaf of stringLeaves(record)) {
        SMR_PATTERN.lastIndex = 0
        for (const match of leaf.value.matchAll(SMR_PATTERN)) {
            const integerPart = match[1].replaceAll(',', '')
            const decimalPart = match[2] || ''
            const number = decimalPart ? Number(`${integerPart}.${decimalPart}`) : Number(integerPart)
            matches.push({ path: leaf.path, raw: match[0], value: number, whole: Number.isSafeInteger(number) && number >= 0 })
        }
    }
    const values = [...new Set(matches.filter((match) => match.whole).map((match) => match.value))]
    const decimal = matches.some((match) => !match.whole)
    return { matches, reading: values.length === 1 && !decimal ? values[0] : null, classification: !matches.length ? 'no-smr' : decimal ? 'decimal-smr' : values.length > 1 ? 'conflicting-smr' : 'exact-smr' }
}

function greenTreeDate(record, field) {
    const raw = String(record?.[field] || '').trim()
    const iso = dateOnly(raw)
    if (iso) return iso
    const slash = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
    return slash ? `${slash[3]}-${slash[2].padStart(2, '0')}-${slash[1].padStart(2, '0')}` : ''
}

async function fetchGreenTreeJob(jobNumber) {
    const origin = new URL(process.env.LIFTTRUCKS_API_ORIGIN || 'https://webview.liftrucks.co.nz').origin
    const url = new URL(`/api/01/JCJob/${encodeURIComponent(jobNumber)}`, origin)
    url.searchParams.set('ApiKey', process.env.LIFTTRUCKS_API_KEY || '500256')
    const authorization = Buffer.from(`${requiredEnvironment('LIFTTRUCKS_API_USERNAME')}:${requiredEnvironment('LIFTTRUCKS_API_PASSWORD')}`).toString('base64')
    for (let attempt = 1; attempt <= 3; attempt += 1) {
        const response = await fetch(url, { headers: { Accept: 'application/xml', Authorization: `Basic ${authorization}` } })
        if (response.status === 404) return { status: 'not-found', classification: 'not-found', reading: null, completeDate: '' }
        if (response.ok) {
            const records = greenTreeRecords(await response.text())
            const exact = records.filter((record) => String(record.Code || '').trim().toUpperCase() === jobNumber.toUpperCase())
            if (exact.length !== 1) return { status: exact.length ? 'duplicate' : 'not-found', classification: 'not-found', reading: null, completeDate: '' }
            const smr = extractSmr(exact[0])
            return { status: 'found', classification: smr.classification, reading: smr.reading, completeDate: greenTreeDate(exact[0], 'CompleteDate'), smrField: smr.matches[0]?.path || '', smrText: smr.matches[0]?.raw || '' }
        }
        if ((response.status === 429 || response.status >= 500) && attempt < 3) { await new Promise((resolve) => setTimeout(resolve, attempt * 1000)); continue }
        return { status: `http-${response.status}`, classification: 'lookup-failed', reading: null, completeDate: '' }
    }
    return { status: 'failed', classification: 'lookup-failed', reading: null, completeDate: '' }
}

async function mapWithConcurrency(items, limit, worker) {
    const results = new Array(items.length)
    let cursor = 0
    async function run() { while (cursor < items.length) { const index = cursor++; results[index] = await worker(items[index], index) } }
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run))
    return results
}

function csvValue(value) {
    const text = value == null ? '' : String(value)
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

function reportCsv(rows) {
    const headers = ['Job Number', 'Fleet', 'Service Type', 'Current Status', 'GreenTree Status', 'Current Hours', 'Current Meter Date', 'GreenTree Complete Date', 'First Labour Date', 'Latest Labour Date', 'Labour Hours', 'Proposed Completed Date', 'Eligibility', 'Reason']
    return [headers.join(','), ...rows.map((row) => [row.jobNumber, row.fleet, row.serviceType, row.currentStatus, row.greenTreeStatus, row.currentHours, row.currentMeterDate, row.greenTreeCompleteDate, row.firstWorkDate, row.latestWorkDate, row.labourHours, row.proposedCompletedDate, row.eligible ? 'eligible' : 'blocked', row.reasonCode].map(csvValue).join(','))].join('\r\n') + '\r\n'
}

function completionPayload(candidate) {
    return { gr_status: COMPLETE_JOB_STATUS, gr_completeddate: candidate.proposedCompletedDate, gr_hourmeterrecordeddate: candidate.proposedMeterDate, gr_hourmeterapprovalreference: candidate.proposedApprovalReference }
}

async function patchAllAtomically(origin, token, candidates) {
    const batchBoundary = `batch_${randomUUID()}`
    const changeBoundary = `changeset_${randomUUID()}`
    const lines = [`--${batchBoundary}`, `Content-Type: multipart/mixed;boundary=${changeBoundary}`, '']
    candidates.forEach((candidate, index) => {
        lines.push(`--${changeBoundary}`, 'Content-Type: application/http', 'Content-Transfer-Encoding: binary', `Content-ID: ${index + 1}`, '')
        lines.push(`PATCH ${origin}/api/data/v9.2/gr_jobs(${candidate.jobId}) HTTP/1.1`, 'Accept: application/json', 'Content-Type: application/json;type=entry', `If-Match: ${candidate.etag}`, '', JSON.stringify(completionPayload(candidate)))
    })
    lines.push(`--${changeBoundary}--`, `--${batchBoundary}--`, '')
    const response = await fetch(`${origin}/api/data/v9.2/$batch`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': `multipart/mixed;boundary=${batchBoundary}`, 'OData-MaxVersion': '4.0', 'OData-Version': '4.0' },
        body: lines.join('\r\n'),
    })
    const body = await response.text()
    if (!response.ok || /HTTP\/1\.1\s+[45]\d\d/i.test(body)) throw new Error(`Atomic Job update failed (${response.status}); the changeset was not committed.`)
}

async function verifyCandidate(origin, token, candidate) {
    const url = `${origin}/api/data/v9.2/gr_jobs(${candidate.jobId})`
    const verify = await fetch(`${url}?$select=gr_status,gr_completeddate,gr_hourmeter,gr_hourmeterrecordeddate,gr_hourmeterapprovalreference`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } })
    if (!verify.ok) throw new Error(`Job ${candidate.jobNumber} verification failed (${verify.status}).`)
    const current = await verify.json()
    if (current.gr_status !== COMPLETE_JOB_STATUS || dateOnly(current.gr_completeddate) !== candidate.proposedCompletedDate
        || current.gr_hourmeter !== candidate.currentHours || dateOnly(current.gr_hourmeterrecordeddate) !== candidate.proposedMeterDate
        || current.gr_hourmeterapprovalreference !== candidate.proposedApprovalReference) throw new Error(`Job ${candidate.jobNumber} did not retain the approved completion values.`)
}

await loadEnvironment()
const configuredOrigin = new URL(requiredEnvironment('DATAVERSE_URL')).origin
const applicationAuthentication = readIdentity === 'application' ? await acquireApplicationToken() : null
const origin = applicationAuthentication?.origin || configuredOrigin
const readToken = applicationAuthentication?.token || acquireDelegatedToken(origin)
const jobs = await readJobs(origin, readToken)
const jobNumbers = jobs.map((job) => String(job.gr_jobnumber || '').trim().toUpperCase()).filter(Boolean)
const labourRows = jobNumbers.length ? await readLabour(origin, readToken, jobNumbers) : []
process.stdout.write(`Loaded ${jobs.length} incomplete terminal GreenTree A/B/C Service Jobs with trusted-hour candidates.\n`)
let checked = 0
const auditRows = await mapWithConcurrency(jobs, 6, async (job) => {
    const jobNumber = String(job.gr_jobnumber || '').trim().toUpperCase()
    const labour = summarizeLabour(labourRows, jobNumber)
    const greenTree = await fetchGreenTreeJob(jobNumber)
    const assessment = assessHistoricalServiceCompletion({ job, labour, greenTree, minimumWorkDate, today: maximumWorkDate })
    checked += 1
    if (checked % 25 === 0 || checked === jobs.length) process.stdout.write(`Checked ${checked} of ${jobs.length}.\n`)
    return {
        jobNumber, jobId: String(job.gr_jobid || '').toLowerCase(), etag: job['@odata.etag'] || '',
        fleet: job.gr_Equipment?.gr_fleet || '', equipmentId: String(job._gr_equipment_value || '').toLowerCase(),
        serviceType: SERVICE_TYPE_LABELS.get(job.gr_servicetype) || String(job.gr_servicetype || ''), serviceTypeValue: job.gr_servicetype,
        currentStatus: STATUS_LABELS.get(job.gr_status) || String(job.gr_status || ''), currentStatusValue: job.gr_status,
        greenTreeStatus: String(job.gr_greentreestatus || '').trim().toLowerCase(), currentHours: Number(job.gr_hourmeter),
        currentMeterDate: dateOnly(job.gr_hourmeterrecordeddate), currentApprovalReference: job.gr_hourmeterapprovalreference || '',
        greenTreeCompleteDate: greenTree.completeDate || '', greenTreeSmr: greenTree.reading ?? null,
        firstWorkDate: labour.firstWorkDate, latestWorkDate: labour.latestWorkDate, labourHours: labour.totalHours,
        ...assessment,
    }
})
const candidates = auditRows.filter((row) => row.eligible).map((row) => ({
    jobNumber: row.jobNumber, jobId: row.jobId, etag: row.etag, equipmentId: row.equipmentId, fleet: row.fleet,
    serviceTypeValue: row.serviceTypeValue, currentStatusValue: row.currentStatusValue,
    currentHours: row.currentHours, currentMeterDate: row.currentMeterDate, currentApprovalReference: row.currentApprovalReference,
    proposedCompletedDate: row.proposedCompletedDate, proposedMeterDate: row.proposedMeterDate, proposedApprovalReference: row.proposedApprovalReference,
})).sort((left, right) => left.jobId.localeCompare(right.jobId))
const fingerprint = createHash('sha256').update(JSON.stringify(candidates)).digest('hex')
const reasons = Object.fromEntries([...new Set(auditRows.filter((row) => !row.eligible).map((row) => row.reasonCode))].sort().map((reason) => [reason, auditRows.filter((row) => row.reasonCode === reason).length]))
const counts = { scopedJobs: jobs.length, eligible: candidates.length, blocked: auditRows.length - candidates.length, reasons }
await mkdir(outputDirectory, { recursive: true })
const dateStamp = new Date().toISOString().slice(0, 10)
const suffix = jobNumberFilter ? `-${jobNumberFilter}` : ''
const reportPath = path.join(outputDirectory, `historical-service-completion-reconciliation${suffix}-${dateStamp}.csv`)
const planPath = path.join(outputDirectory, `historical-service-completion-plan${suffix}-${dateStamp}.json`)
await writeFile(reportPath, reportCsv(auditRows), 'utf8')
await writeFile(planPath, JSON.stringify({ generatedUtc: new Date().toISOString(), mode, environment: origin, readIdentity, minimumWorkDate, maximumWorkDate, jobNumberFilter: jobNumberFilter || null, fingerprint, counts, candidates }, null, 2), 'utf8')
process.stdout.write(`${JSON.stringify({ counts, fingerprint, reportPath, planPath }, null, 2)}\n`)
if (mode === 'plan') process.exit(0)
if (!approvedFingerprint || approvedFingerprint !== fingerprint) fail(`Apply requires --approve-fingerprint ${fingerprint}`)
if (!Number.isSafeInteger(approvedCount) || approvedCount !== candidates.length) fail(`Apply requires --approve-count ${candidates.length}`)
if (!candidates.length) fail('There are no eligible historical Service completions to apply.')
if (candidates.length > maximumUpdates) fail(`The plan contains ${candidates.length} updates, exceeding the safety limit of ${maximumUpdates}.`)
const rollbackDirectory = path.join(repositoryRoot, '.tmp')
const rollbackPath = path.join(rollbackDirectory, `historical-service-completion-rollback${suffix}-${dateStamp}.json`)
await mkdir(rollbackDirectory, { recursive: true })
await writeFile(rollbackPath, JSON.stringify({ capturedUtc: new Date().toISOString(), environment: origin, fingerprint, candidates }, null, 2), 'utf8')
const writeToken = readIdentity === 'delegated' ? readToken : acquireDelegatedToken(origin)
await patchAllAtomically(origin, writeToken, candidates)
process.stdout.write(`Atomically applied ${candidates.length} approved Job updates.\n`)
for (let index = 0; index < candidates.length; index += 1) {
    await verifyCandidate(origin, writeToken, candidates[index])
    if ((index + 1) % 25 === 0 || index + 1 === candidates.length) process.stdout.write(`Verified ${index + 1} of ${candidates.length}.\n`)
}
process.stdout.write(`${JSON.stringify({ applied: candidates.length, verified: candidates.length, rollbackPath }, null, 2)}\n`)
