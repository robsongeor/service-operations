import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

const repositoryRoot = path.resolve(import.meta.dirname, '..')
const COMPLETE_JOB_STATUS = 122830003
const SERVICE_JOB_TYPE = 122830001
const ACTUAL_READING_TYPE = 122830000
const DEFAULT_SOURCE = path.join(repositoryRoot, 'outputs', '2026-12-01-service-jobs-export', 'service-jobs-or-description-contains-service-2026-12-01.csv')
const DEFAULT_OUTPUT_DIRECTORY = path.join(repositoryRoot, 'reports')
const SMR_PATTERN = /\bSMR\b(?:\s+(?:reading|meter))?\s*(?:(?:is|was|of)\s*)?(?:[:=#-]\s*)?([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,9})(?:\.([0-9]+))?\s*(?:hours?|hrs?|hr|h)?\b/gi

const argumentsByName = new Map()
for (let index = 2; index < process.argv.length; index += 1) {
    const value = process.argv[index]
    if (!value.startsWith('--')) continue
    const next = process.argv[index + 1]
    argumentsByName.set(value.slice(2), next && !next.startsWith('--') ? process.argv[++index] : true)
}

const mode = String(argumentsByName.get('mode') || 'plan').toLowerCase()
const scope = String(argumentsByName.get('scope') || 'source').toLowerCase()
const completeFromStory = argumentsByName.get('complete-from-story') === true
const sourcePath = path.resolve(String(argumentsByName.get('source') || DEFAULT_SOURCE))
const outputDirectory = path.resolve(String(argumentsByName.get('output-directory') || DEFAULT_OUTPUT_DIRECTORY))
const approvedFingerprint = String(argumentsByName.get('approve-fingerprint') || '').trim().toLowerCase()
if (!['plan', 'apply'].includes(mode)) fail('Mode must be plan or apply.')
if (!['source', 'live-closed'].includes(scope)) fail('Scope must be source or live-closed.')
if (scope === 'live-closed' && completeFromStory) fail('Live closed-job audits cannot complete operational Jobs from GreenTree status alone.')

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
                const raw = match[2].trim()
                process.env[match[1]] = raw.replace(/^(['"])(.*)\1$/, '$2')
            }
        } catch (error) {
            if (error?.code !== 'ENOENT') throw error
        }
    }
}

function requiredEnvironment(name) {
    const value = String(process.env[name] || '').trim()
    if (!value) fail(`${name} is not configured.`)
    return value
}

async function acquireDataverseToken() {
    const origin = new URL(requiredEnvironment('DATAVERSE_URL')).origin
    const response = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(requiredEnvironment('DATAVERSE_TENANT_ID'))}/oauth2/v2.0/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
            grant_type: 'client_credentials',
            client_id: requiredEnvironment('DATAVERSE_CLIENT_ID'),
            client_secret: requiredEnvironment('DATAVERSE_CLIENT_SECRET'),
            scope: `${origin}/.default`,
        }),
    })
    if (!response.ok) fail(`Dataverse application sign-in failed (${response.status}).`)
    const body = await response.json()
    if (!body.access_token) fail('Dataverse application sign-in returned no token.')
    return { origin, token: body.access_token }
}

function acquireDelegatedDataverseToken(origin) {
    const executable = process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : 'az'
    const cliArguments = ['account', 'get-access-token', '--resource', origin, '--output', 'json']
    const argumentsWithLauncher = process.platform === 'win32'
        ? ['/d', '/s', '/c', 'az', ...cliArguments]
        : cliArguments
    try {
        const output = execFileSync(executable, argumentsWithLauncher, {
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
        })
        const token = JSON.parse(output)?.accessToken
        if (typeof token === 'string' && token) return token
    } catch {
        // Return one redacted error below; never print CLI output or the token.
    }
    fail('A delegated Dataverse token could not be obtained from the current Azure CLI session.')
}

function parseCsv(text) {
    const rows = []
    let row = []
    let field = ''
    let quoted = false
    for (let index = 0; index < text.length; index += 1) {
        const character = text[index]
        if (quoted) {
            if (character === '"' && text[index + 1] === '"') { field += '"'; index += 1 }
            else if (character === '"') quoted = false
            else field += character
        } else if (character === '"') quoted = true
        else if (character === ',') { row.push(field); field = '' }
        else if (character === '\n') { row.push(field.replace(/\r$/, '')); rows.push(row); row = []; field = '' }
        else field += character
    }
    if (field || row.length) { row.push(field.replace(/\r$/, '')); rows.push(row) }
    const headers = rows.shift() || []
    return rows.filter((values) => values.some(Boolean)).map((values) => Object.fromEntries(headers.map((header, index) => [header, values[index] || ''])))
}

async function readDataverseJobs(origin, token, sourceRows) {
    const jobs = new Map()
    const ids = [...new Set(sourceRows.map((row) => String(row['Job ID'] || '').trim().toLowerCase()).filter(Boolean))]
    for (let index = 0; index < ids.length; index += 20) {
        const filter = ids.slice(index, index + 20).map((id) => `gr_jobid eq ${id}`).join(' or ')
        const query = new URLSearchParams({
            '$select': 'gr_jobid,gr_jobnumber,gr_description,gr_jobtype,gr_servicetype,gr_status,statecode,gr_registrationvoid,gr_completeddate,gr_hourmeter,gr_hourmeterrecordeddate,gr_hourmeterreadingtype,gr_hourmeterapprovalreference,gr_greentreestatus,_gr_equipment_value',
            '$filter': filter,
            '$expand': 'gr_Equipment($select=gr_equipmentid,gr_fleet,gr_serial,gr_make,gr_model)',
        })
        const response = await fetch(`${origin}/api/data/v9.2/gr_jobs?${query}`, {
            headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        })
        if (!response.ok) fail(`Dataverse Job read failed (${response.status}).`)
        for (const job of (await response.json()).value || []) jobs.set(String(job.gr_jobid).toLowerCase(), job)
    }
    return jobs
}

async function readClosedDataverseJobs(origin, token) {
    const jobs = new Map()
    const query = new URLSearchParams({
        '$select': 'gr_jobid,gr_jobnumber,gr_description,gr_jobtype,gr_servicetype,gr_status,statecode,gr_registrationvoid,gr_completeddate,gr_hourmeter,gr_hourmeterrecordeddate,gr_hourmeterreadingtype,gr_hourmeterapprovalreference,gr_greentreestatus,_gr_equipment_value',
        '$filter': "statecode eq 0 and gr_registrationvoid ne true and gr_jobnumber ne null and _gr_equipment_value ne null and (gr_greentreestatus eq 'closed' or gr_greentreestatus eq 'finalised')",
        '$expand': 'gr_Equipment($select=gr_equipmentid,gr_fleet,gr_serial,gr_make,gr_model)',
        '$orderby': 'gr_jobnumber asc',
    })
    let next = `${origin}/api/data/v9.2/gr_jobs?${query}`
    while (next) {
        const response = await fetch(next, {
            headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
        })
        if (!response.ok) fail(`Dataverse closed Job read failed (${response.status}).`)
        const page = await response.json()
        for (const job of page.value || []) jobs.set(String(job.gr_jobid).toLowerCase(), job)
        next = page['@odata.nextLink'] || ''
    }
    return jobs
}

function decodeXml(value) {
    return String(value || '')
        .replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1')
        .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCodePoint(Number.parseInt(code, 16)))
        .replace(/&#([0-9]+);/g, (_match, code) => String.fromCodePoint(Number.parseInt(code, 10)))
        .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"')
        .replaceAll('&apos;', "'").replaceAll('&amp;', '&').trim()
}

function greenTreeRecords(body) {
    const trimmed = body.trim()
    if (!trimmed) return []
    if (trimmed.startsWith('<')) {
        return [...trimmed.matchAll(/<JCJob(?:\s[^>]*)?>([\s\S]*?)<\/JCJob>/gi)].map((jobMatch) => {
            const record = {}
            for (const match of jobMatch[1].matchAll(/<([A-Za-z0-9_]+)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g)) record[match[1]] = decodeXml(match[2])
            return record
        })
    }
    const parsed = JSON.parse(trimmed)
    const envelope = Array.isArray(parsed) ? parsed[0] : parsed
    return Array.isArray(envelope?.JCJobs) ? envelope.JCJobs : []
}

async function fetchGreenTreeJob(jobNumber) {
    const origin = new URL(process.env.LIFTTRUCKS_API_ORIGIN || 'https://webview.liftrucks.co.nz').origin
    const url = new URL(`/api/01/JCJob/${encodeURIComponent(jobNumber)}`, origin)
    url.searchParams.set('ApiKey', process.env.LIFTTRUCKS_API_KEY || '500256')
    const authorization = Buffer.from(`${requiredEnvironment('LIFTTRUCKS_API_USERNAME')}:${requiredEnvironment('LIFTTRUCKS_API_PASSWORD')}`).toString('base64')
    for (let attempt = 1; attempt <= 3; attempt += 1) {
        const response = await fetch(url, { headers: { Accept: 'application/xml', Authorization: `Basic ${authorization}` } })
        if (response.status === 404) return { status: 'not-found', record: null }
        if (response.ok) {
            const records = greenTreeRecords(await response.text())
            const exact = records.filter((record) => String(record.Code || '').trim().toUpperCase() === jobNumber.toUpperCase())
            if (exact.length !== 1) return { status: exact.length ? 'duplicate' : 'not-found', record: null }
            return { status: 'found', record: exact[0] }
        }
        if ((response.status === 429 || response.status >= 500) && attempt < 3) {
            await new Promise((resolve) => setTimeout(resolve, attempt * 1000))
            continue
        }
        return { status: `http-${response.status}`, record: null }
    }
    return { status: 'failed', record: null }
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
            matches.push({
                path: leaf.path,
                raw: match[0],
                value: number,
                whole: Number.isSafeInteger(number) && number >= 0,
            })
        }
    }
    const validValues = [...new Set(matches.filter((match) => match.whole).map((match) => match.value))]
    const decimalMatches = matches.filter((match) => !match.whole)
    return {
        matches,
        reading: validValues.length === 1 && decimalMatches.length === 0 ? validValues[0] : null,
        classification: !matches.length ? 'no-smr' : decimalMatches.length ? 'decimal-smr' : validValues.length > 1 ? 'conflicting-smr' : 'exact-smr',
    }
}

function dateOnly(value) {
    const match = String(value || '').match(/^\d{4}-\d{2}-\d{2}/)
    if (!match) return ''
    const parsed = new Date(`${match[0]}T00:00:00Z`)
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === match[0] ? match[0] : ''
}

function greenTreeDate(record, field) {
    const value = String(record?.[field] || '').trim()
    if (!value) return ''
    const iso = dateOnly(value)
    if (iso) return iso
    const slash = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
    return slash ? `${slash[3]}-${slash[2].padStart(2, '0')}-${slash[1].padStart(2, '0')}` : ''
}

function approvalReference(jobNumber, reading, recordedDate) {
    return `greentree-job-story|${jobNumber}|${reading}|${recordedDate}`.slice(0, 100)
}

function csvValue(value) {
    const text = value == null ? '' : String(value)
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

function reportCsv(rows) {
    const headers = ['Job Number', 'Job ID', 'Equipment Fleet', 'Job Type', 'GreenTree Status', 'Current Status', 'Completed Date', 'Completion Date Source', 'Current Hours', 'SMR Reading', 'Classification', 'GreenTree Field', 'SMR Text', 'Will Complete Job', 'Eligibility', 'Reason']
    return [headers.join(','), ...rows.map((row) => [
        row.jobNumber, row.jobId, row.fleet, row.jobType, row.greenTreeStatus, row.currentStatus, row.completedDate, row.completionDateSource,
        row.currentHours, row.smrReading, row.classification, row.greenTreeField, row.smrText,
        row.willCompleteJob ? 'Yes' : 'No', row.eligibility, row.reason,
    ].map(csvValue).join(','))].join('\r\n') + '\r\n'
}

async function mapWithConcurrency(items, limit, worker) {
    const results = new Array(items.length)
    let cursor = 0
    async function run() {
        while (cursor < items.length) {
            const index = cursor++
            results[index] = await worker(items[index], index)
        }
    }
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run))
    return results
}

async function patchJob(origin, token, candidate) {
    const url = `${origin}/api/data/v9.2/gr_jobs(${candidate.jobId})`
    const payload = {
        gr_hourmeter: candidate.smrReading,
        gr_hourmeterrecordeddate: candidate.completedDate,
        gr_hourmeterreadingtype: ACTUAL_READING_TYPE,
        gr_hourmeterapprovalreference: approvalReference(candidate.jobNumber, candidate.smrReading, candidate.completedDate),
        ...(candidate.willCompleteJob ? {
            gr_status: COMPLETE_JOB_STATUS,
            gr_completeddate: candidate.completedDate,
        } : {}),
    }
    const response = await fetch(url, {
        method: 'PATCH',
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'If-Match': candidate.etag,
        },
        body: JSON.stringify(payload),
    })
    if (!response.ok) {
        const responseText = (await response.text()).replace(/\s+/g, ' ').slice(0, 500)
        throw new Error(`Job ${candidate.jobNumber} update failed (${response.status}): ${responseText || 'No validation detail returned.'}`)
    }
    const verify = await fetch(`${url}?$select=gr_status,gr_completeddate,gr_hourmeter,gr_hourmeterrecordeddate,gr_hourmeterreadingtype,gr_hourmeterapprovalreference`, {
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    })
    if (!verify.ok) throw new Error(`Job ${candidate.jobNumber} verification failed (${verify.status}).`)
    const current = await verify.json()
    if (current.gr_hourmeter !== candidate.smrReading
        || dateOnly(current.gr_hourmeterrecordeddate) !== candidate.completedDate
        || current.gr_hourmeterreadingtype !== ACTUAL_READING_TYPE
        || current.gr_hourmeterapprovalreference !== payload.gr_hourmeterapprovalreference
        || (candidate.willCompleteJob && (current.gr_status !== COMPLETE_JOB_STATUS
            || dateOnly(current.gr_completeddate) !== candidate.completedDate))) {
        throw new Error(`Job ${candidate.jobNumber} did not retain the verified hour-meter values.`)
    }
}

await loadEnvironment()
const { origin, token: applicationToken } = await acquireDataverseToken()
const token = mode === 'apply' ? acquireDelegatedDataverseToken(origin) : applicationToken
const sourceRows = scope === 'live-closed' ? [] : parseCsv(await readFile(sourcePath, 'utf8'))
const jobs = scope === 'live-closed'
    ? await readClosedDataverseJobs(origin, token)
    : await readDataverseJobs(origin, token, sourceRows)
const scopedRows = scope === 'live-closed'
    ? [...jobs.values()].map((job) => ({ row: { 'Job ID': job.gr_jobid }, job }))
    : sourceRows.map((row) => ({ row, job: jobs.get(String(row['Job ID'] || '').trim().toLowerCase()) }))
        .filter(({ job }) => job?.gr_jobtype === SERVICE_JOB_TYPE)
const missingMeterRows = scopedRows.filter(({ job }) => job.gr_hourmeter == null)

process.stdout.write(scope === 'live-closed'
    ? `Loaded ${scopedRows.length} equipment-linked GreenTree Closed/Finalised Jobs; ${missingMeterRows.length} have no Job hour reading.\n`
    : `Loaded ${sourceRows.length} source rows; ${scopedRows.length} are live Service Jobs and ${missingMeterRows.length} have no Job hour reading.\n`)
let completed = 0
const auditRows = await mapWithConcurrency(missingMeterRows, 6, async ({ job }) => {
    const jobNumber = String(job.gr_jobnumber || '').trim()
    const result = jobNumber ? await fetchGreenTreeJob(jobNumber) : { status: 'missing-job-number', record: null }
    const extracted = result.record ? extractSmr(result.record) : { matches: [], reading: null, classification: result.status }
    const existingCompletionDate = dateOnly(job.gr_completeddate)
    const greenTreeCompletionDate = greenTreeDate(result.record, 'CompleteDate')
    const greenTreeModifiedDate = greenTreeDate(result.record, 'ModifiedTimeStamp')
    const completedDate = existingCompletionDate || greenTreeCompletionDate || (completeFromStory ? greenTreeModifiedDate : '')
    const completionDateSource = existingCompletionDate ? 'Dataverse completed date'
        : greenTreeCompletionDate ? 'GreenTree complete date'
            : completedDate ? 'GreenTree modified date' : ''
    let reason = ''
    if (!jobNumber) reason = 'Job has no Job Number.'
    else if (result.status !== 'found') reason = `GreenTree exact lookup: ${result.status}.`
    else if (job.statecode !== 0 || job.gr_registrationvoid === true) reason = 'Job is inactive or void.'
    else if (!job._gr_equipment_value && !completeFromStory) reason = 'Job has no Equipment binding.'
    else if (!completedDate) reason = 'No valid completion date is available.'
    else if (completedDate > new Date().toISOString().slice(0, 10)) reason = 'Completion date is in the future.'
    else if (extracted.classification !== 'exact-smr') reason = `GreenTree story classification: ${extracted.classification}.`
    else if (scope === 'live-closed' && extracted.reading > 100000) reason = 'SMR exceeds 100,000 hours and requires manual review.'
    else if (completeFromStory && job.gr_status === COMPLETE_JOB_STATUS) reason = 'Job is already Complete.'
    else if (scope === 'source' && !completeFromStory && job.gr_status !== COMPLETE_JOB_STATUS) reason = 'Job is not Complete.'
    const match = extracted.matches.find((item) => item.whole && item.value === extracted.reading) || extracted.matches[0]
    completed += 1
    if (completed % 25 === 0 || completed === missingMeterRows.length) process.stdout.write(`Checked ${completed} of ${missingMeterRows.length} missing readings.\n`)
    return {
        jobNumber,
        jobId: String(job.gr_jobid).toLowerCase(),
        equipmentId: String(job._gr_equipment_value || '').toLowerCase(),
        fleet: job.gr_Equipment?.gr_fleet || '',
        jobType: job.gr_jobtype ?? '',
        greenTreeStatus: String(job.gr_greentreestatus || '').trim().toLowerCase(),
        hasEquipmentBinding: Boolean(job._gr_equipment_value),
        currentStatus: job.gr_status,
        currentCompletedDate: dateOnly(job.gr_completeddate),
        completedDate,
        completionDateSource,
        currentHours: job.gr_hourmeter ?? '',
        currentReadingType: job.gr_hourmeterreadingtype ?? null,
        currentApprovalReference: job.gr_hourmeterapprovalreference ?? null,
        smrReading: extracted.reading ?? '',
        classification: extracted.classification,
        greenTreeField: match?.path || '',
        smrText: match?.raw || '',
        willCompleteJob: completeFromStory && job.gr_status !== COMPLETE_JOB_STATUS,
        eligibility: reason ? 'blocked' : 'eligible',
        reason,
        etag: job['@odata.etag'] || '',
    }
})

const existingRows = scope === 'live-closed' ? scopedRows.filter(({ job }) => job.gr_hourmeter != null).map(({ job }) => ({
    jobNumber: String(job.gr_jobnumber || '').trim(),
    jobId: String(job.gr_jobid).toLowerCase(),
    equipmentId: String(job._gr_equipment_value || '').toLowerCase(),
    fleet: job.gr_Equipment?.gr_fleet || '',
    jobType: job.gr_jobtype ?? '',
    greenTreeStatus: String(job.gr_greentreestatus || '').trim().toLowerCase(),
    hasEquipmentBinding: Boolean(job._gr_equipment_value),
    currentStatus: job.gr_status,
    currentCompletedDate: dateOnly(job.gr_completeddate),
    completedDate: dateOnly(job.gr_hourmeterrecordeddate) || dateOnly(job.gr_completeddate),
    completionDateSource: dateOnly(job.gr_hourmeterrecordeddate) ? 'Dataverse meter recorded date' : dateOnly(job.gr_completeddate) ? 'Dataverse completed date' : '',
    currentHours: job.gr_hourmeter,
    currentReadingType: job.gr_hourmeterreadingtype ?? null,
    currentApprovalReference: job.gr_hourmeterapprovalreference ?? null,
    smrReading: '',
    classification: 'existing-reading',
    greenTreeField: '',
    smrText: '',
    willCompleteJob: false,
    eligibility: 'unchanged',
    reason: 'Job already has an hour-meter reading.',
    etag: job['@odata.etag'] || '',
})) : []
const reportRows = [...existingRows, ...auditRows].sort((left, right) => left.jobNumber.localeCompare(right.jobNumber, undefined, { numeric: true }))

const candidates = auditRows.filter((row) => row.eligibility === 'eligible')
const planMaterial = candidates.map(({ etag: _etag, ...candidate }) => candidate).sort((left, right) => left.jobId.localeCompare(right.jobId))
const fingerprint = createHash('sha256').update(JSON.stringify(planMaterial)).digest('hex')
const counts = {
    operation: completeFromStory ? 'complete-from-greentree-story' : 'meter-only',
    scope,
    sourceRows: scope === 'live-closed' ? null : sourceRows.length,
    scopedJobs: scopedRows.length,
    liveServiceJobs: scope === 'source' ? scopedRows.length : null,
    alreadyHaveHours: scopedRows.length - missingMeterRows.length,
    missingHours: missingMeterRows.length,
    exactSmrFound: auditRows.filter((row) => row.classification === 'exact-smr').length,
    exactSmrEligible: candidates.length,
    exactSmrEligibleWithoutEquipment: candidates.filter((row) => !row.hasEquipmentBinding).length,
    exactSmrHeldAsExtreme: auditRows.filter((row) => row.reason === 'SMR exceeds 100,000 hours and requires manual review.').length,
    exactSmrHeldBecauseJobNotComplete: auditRows.filter((row) => row.classification === 'exact-smr' && row.reason === 'Job is not Complete.').length,
    noSmr: auditRows.filter((row) => row.classification === 'no-smr').length,
    conflictingSmr: auditRows.filter((row) => row.classification === 'conflicting-smr').length,
    decimalSmr: auditRows.filter((row) => row.classification === 'decimal-smr').length,
    missingJobNumber: auditRows.filter((row) => row.classification === 'missing-job-number').length,
    greenTreeNotFound: auditRows.filter((row) => row.classification === 'not-found').length,
    blockedOther: auditRows.filter((row) => row.eligibility === 'blocked' && !['no-smr', 'conflicting-smr', 'decimal-smr'].includes(row.classification)).length,
}

await mkdir(outputDirectory, { recursive: true })
const dateStamp = new Date().toISOString().slice(0, 10)
const outputName = completeFromStory ? 'greentree-job-story-completion' : 'greentree-job-story-meter'
const reportPath = path.join(outputDirectory, `${outputName}-reconciliation-${dateStamp}.csv`)
const planPath = path.join(outputDirectory, `${outputName}-plan-${dateStamp}.json`)
await writeFile(reportPath, reportCsv(reportRows), 'utf8')
await writeFile(planPath, JSON.stringify({ generatedUtc: new Date().toISOString(), mode, scope, sourcePath: scope === 'live-closed' ? null : sourcePath, environment: origin, fingerprint, counts, candidates }, null, 2), 'utf8')

process.stdout.write(`${JSON.stringify({ counts, fingerprint, reportPath, planPath }, null, 2)}\n`)
if (mode === 'plan') process.exit(0)
if (!approvedFingerprint || approvedFingerprint !== fingerprint) fail(`Apply requires --approve-fingerprint ${fingerprint}`)
if (!candidates.length) fail('There are no eligible GreenTree SMR readings to apply.')
const rollbackDirectory = path.join(repositoryRoot, '.tmp')
const rollbackPath = path.join(rollbackDirectory, `${outputName}-rollback-${dateStamp}.json`)
await mkdir(rollbackDirectory, { recursive: true })
await writeFile(rollbackPath, JSON.stringify({
    capturedUtc: new Date().toISOString(),
    environment: origin,
    fingerprint,
    operation: completeFromStory ? 'complete-from-greentree-story' : 'meter-only',
    candidates,
}, null, 2), 'utf8')
process.stdout.write(`Captured pre-change rollback snapshot at ${rollbackPath}.\n`)
for (let index = 0; index < candidates.length; index += 1) {
    await patchJob(origin, token, candidates[index])
    if ((index + 1) % 25 === 0 || index + 1 === candidates.length) process.stdout.write(`Applied and verified ${index + 1} of ${candidates.length}.\n`)
}

const refreshedJobs = scope === 'live-closed'
    ? await readClosedDataverseJobs(origin, token)
    : await readDataverseJobs(origin, token, sourceRows)
const remainingMissing = [...refreshedJobs.values()].filter((job) => (scope === 'live-closed' || job?.gr_jobtype === SERVICE_JOB_TYPE) && job.gr_hourmeter == null).length
const remainingNotComplete = scope === 'live-closed' ? null : [...refreshedJobs.values()].filter((job) => job?.gr_jobtype === SERVICE_JOB_TYPE && job.gr_status !== COMPLETE_JOB_STATUS).length
process.stdout.write(`${JSON.stringify({ applied: candidates.length, verified: candidates.length, remainingMissing, remainingNotComplete, rollbackPath }, null, 2)}\n`)
