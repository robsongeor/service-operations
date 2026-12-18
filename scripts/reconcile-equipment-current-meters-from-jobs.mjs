import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const repositoryRoot = path.resolve(import.meta.dirname, '..')
const ACTUAL_READING_TYPE = 122830000
const COMPLETE_JOB_STATUS = 122830003
const MAX_AUTOMATIC_HOURS = 100000
const GUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

const argumentsByName = new Map()
for (let index = 2; index < process.argv.length; index += 1) {
    const value = process.argv[index]
    if (!value.startsWith('--')) continue
    const next = process.argv[index + 1]
    argumentsByName.set(value.slice(2), next && !next.startsWith('--') ? process.argv[++index] : true)
}
const mode = String(argumentsByName.get('mode') || 'plan').toLowerCase()
const outputDirectory = path.resolve(String(argumentsByName.get('output-directory') || path.join(repositoryRoot, 'outputs', 'equipment-current-meter-reconciliation')))
const approvedFingerprint = String(argumentsByName.get('approve-fingerprint') || '').trim().toLowerCase()
if (!['plan', 'apply'].includes(mode)) fail('Mode must be plan or apply.')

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

async function applicationAccess() {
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

function delegatedAccessToken(origin) {
    const executable = process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : 'az'
    const cliArguments = ['account', 'get-access-token', '--resource', origin, '--output', 'json']
    const launcherArguments = process.platform === 'win32' ? ['/d', '/s', '/c', 'az', ...cliArguments] : cliArguments
    try {
        const output = execFileSync(executable, launcherArguments, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
        const token = JSON.parse(output)?.accessToken
        if (typeof token === 'string' && token) return token
    } catch {
        // Return one redacted failure below.
    }
    fail('A delegated Dataverse token could not be obtained from the current Azure CLI session.')
}

function dateOnly(value) {
    const match = String(value || '').match(/^\d{4}-\d{2}-\d{2}/)
    if (!match) return ''
    const parsed = new Date(`${match[0]}T00:00:00Z`)
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === match[0] ? match[0] : ''
}

function validHours(value) {
    return Number.isSafeInteger(value) && value >= 0 && value <= MAX_AUTOMATIC_HOURS
}

function approvedJobCardReading(job) {
    const fields = String(job.gr_hourmeterapprovalreference || '').split('|')
    return fields.length === 4
        && GUID.test(fields[0])
        && fields[1] === String(job.gr_hourmeter)
        && fields[2] === dateOnly(job.gr_hourmeterrecordeddate)
        && fields[3].toLowerCase() === String(job._gr_equipment_value || '').toLowerCase()
        && job.gr_hourmeterreadingtype === ACTUAL_READING_TYPE
}

function verifiedGreenTreeReading(job) {
    const fields = String(job.gr_hourmeterapprovalreference || '').split('|')
    const greenTreeStatus = String(job.gr_greentreestatus || '').trim().toLowerCase()
    return fields.length === 4
        && fields[0] === 'greentree-job-story'
        && fields[1].toUpperCase() === String(job.gr_jobnumber || '').trim().toUpperCase()
        && fields[2] === String(job.gr_hourmeter)
        && fields[3] === dateOnly(job.gr_hourmeterrecordeddate)
        && ['closed', 'finalised'].includes(greenTreeStatus)
        && job.gr_hourmeterreadingtype === ACTUAL_READING_TYPE
}

async function readAll(url, token) {
    const rows = []
    let next = url
    while (next) {
        const response = await fetch(next, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } })
        if (!response.ok) fail(`Dataverse read failed (${response.status}).`)
        const page = await response.json()
        rows.push(...(page.value || []))
        next = page['@odata.nextLink'] || ''
    }
    return rows
}

async function readCandidateJobs(origin, token) {
    const query = new URLSearchParams({
        '$select': 'gr_jobid,createdon,gr_jobnumber,gr_status,statecode,gr_registrationvoid,gr_completeddate,gr_hourmeter,gr_hourmeterrecordeddate,gr_hourmeterreadingtype,gr_hourmeterapprovalreference,gr_greentreestatus,_gr_equipment_value',
        '$filter': 'statecode eq 0 and gr_registrationvoid ne true and _gr_equipment_value ne null and gr_hourmeter ne null and gr_hourmeterrecordeddate ne null',
        '$orderby': 'gr_hourmeterrecordeddate asc,gr_jobid asc',
    })
    return readAll(`${origin}/api/data/v9.2/gr_jobs?${query}`, token)
}

async function readEquipment(origin, token, ids) {
    const equipment = new Map()
    for (let index = 0; index < ids.length; index += 20) {
        const filter = ids.slice(index, index + 20).map((id) => `gr_equipmentid eq ${id}`).join(' or ')
        const query = new URLSearchParams({
            '$select': 'gr_equipmentid,gr_fleet,gr_serial,gr_make,gr_model,statecode,gr_currenthourmeter,gr_currenthourmeterrecordeddate',
            '$filter': filter,
        })
        for (const row of await readAll(`${origin}/api/data/v9.2/gr_equipments?${query}`, token)) {
            equipment.set(String(row.gr_equipmentid).toLowerCase(), row)
        }
    }
    return equipment
}

function csvValue(value) {
    const text = value == null ? '' : String(value)
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

function reportCsv(rows) {
    const headers = ['Equipment Fleet', 'Equipment ID', 'Job Number', 'Job ID', 'Reading Source', 'Job Reading', 'Job Reading Date', 'Current Equipment Reading', 'Current Equipment Date', 'Disposition', 'Reason']
    return [headers.join(','), ...rows.map((row) => [row.fleet, row.equipmentId, row.jobNumber, row.jobId, row.source, row.hours, row.date, row.currentHours, row.currentDate, row.disposition, row.reason].map(csvValue).join(','))].join('\r\n') + '\r\n'
}

function selectLatestRows(jobs) {
    const trusted = jobs.filter((job) => validHours(job.gr_hourmeter)
        && Boolean(dateOnly(job.gr_hourmeterrecordeddate))
        && (job.gr_status === COMPLETE_JOB_STATUS || approvedJobCardReading(job) || verifiedGreenTreeReading(job)))
    const groups = new Map()
    for (const job of trusted) {
        const key = String(job._gr_equipment_value).toLowerCase()
        const group = groups.get(key) || []
        group.push(job)
        groups.set(key, group)
    }
    return [...groups.entries()].map(([equipmentId, group]) => {
        const newestDate = group.reduce((latest, job) => dateOnly(job.gr_hourmeterrecordeddate) > latest ? dateOnly(job.gr_hourmeterrecordeddate) : latest, '')
        const newest = group.filter((job) => dateOnly(job.gr_hourmeterrecordeddate) === newestDate)
        const values = [...new Set(newest.map((job) => job.gr_hourmeter))]
        if (values.length !== 1) return { equipmentId, conflict: newest }
        const selected = [...newest].sort((left, right) => String(left.gr_jobid).localeCompare(String(right.gr_jobid))).at(-1)
        return { equipmentId, selected }
    })
}

function classify(latest, equipment) {
    if (latest.conflict) return {
        equipmentId: latest.equipmentId,
        fleet: equipment?.gr_fleet || '',
        jobNumber: latest.conflict.map((job) => job.gr_jobnumber).join(' / '),
        jobId: latest.conflict.map((job) => job.gr_jobid).join(' / '),
        source: 'conflicting latest Jobs',
        hours: [...new Set(latest.conflict.map((job) => job.gr_hourmeter))].join(' / '),
        date: dateOnly(latest.conflict[0]?.gr_hourmeterrecordeddate),
        currentHours: equipment?.gr_currenthourmeter ?? '', currentDate: dateOnly(equipment?.gr_currenthourmeterrecordeddate),
        disposition: 'blocked', reason: 'Different trustworthy Job readings share the newest date.',
    }
    const job = latest.selected
    const date = dateOnly(job.gr_hourmeterrecordeddate)
    const currentDate = dateOnly(equipment?.gr_currenthourmeterrecordeddate)
    const currentHours = equipment?.gr_currenthourmeter
    const base = {
        equipmentId: latest.equipmentId, fleet: equipment?.gr_fleet || '', jobNumber: job.gr_jobnumber || '', jobId: job.gr_jobid,
        source: verifiedGreenTreeReading(job) ? 'GreenTree closed Job story' : approvedJobCardReading(job) ? 'approved Job Card' : 'Complete Job',
        hours: job.gr_hourmeter, date, currentHours: currentHours ?? '', currentDate, equipmentEtag: equipment?.['@odata.etag'] || '',
    }
    if (!equipment || equipment.statecode !== 0) return { ...base, disposition: 'blocked', reason: 'Equipment is missing or inactive.' }
    if (currentDate > date) return { ...base, disposition: 'unchanged', reason: 'Equipment already has a newer dated reading.' }
    if (currentDate === date) return currentHours === job.gr_hourmeter
        ? { ...base, disposition: 'unchanged', reason: 'Equipment already has the same reading and date.' }
        : { ...base, disposition: 'blocked', reason: 'Equipment has a different reading on the same date.' }
    if (!currentDate && currentHours != null && currentHours !== job.gr_hourmeter) {
        return { ...base, disposition: 'blocked', reason: 'Equipment has a different undated reading.' }
    }
    if (currentHours != null && job.gr_hourmeter < currentHours) {
        return { ...base, disposition: 'blocked', reason: 'Newest Job reading is lower than the current Equipment meter; possible reset or data error.' }
    }
    return { ...base, disposition: 'advance', reason: currentDate ? 'Newest trustworthy Job reading is later.' : 'Equipment has no dated reading.' }
}

async function patchAndVerify(origin, token, candidate) {
    const url = `${origin}/api/data/v9.2/gr_equipments(${candidate.equipmentId})`
    const response = await fetch(url, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json', 'If-Match': candidate.equipmentEtag },
        body: JSON.stringify({ gr_currenthourmeter: candidate.hours, gr_currenthourmeterrecordeddate: candidate.date }),
    })
    if (!response.ok) fail(`Equipment ${candidate.fleet || candidate.equipmentId} update failed (${response.status}).`)
    const verify = await fetch(`${url}?$select=gr_currenthourmeter,gr_currenthourmeterrecordeddate`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } })
    if (!verify.ok) fail(`Equipment ${candidate.fleet || candidate.equipmentId} verification failed (${verify.status}).`)
    const body = await verify.json()
    if (body.gr_currenthourmeter !== candidate.hours || dateOnly(body.gr_currenthourmeterrecordeddate) !== candidate.date) {
        fail(`Equipment ${candidate.fleet || candidate.equipmentId} did not retain the verified meter values.`)
    }
}

await loadEnvironment()
const { origin, token: applicationToken } = await applicationAccess()
const token = mode === 'apply' ? delegatedAccessToken(origin) : applicationToken
const jobs = await readCandidateJobs(origin, token)
const latestRows = selectLatestRows(jobs)
const equipment = await readEquipment(origin, token, latestRows.map((row) => row.equipmentId))
const rows = latestRows.map((row) => classify(row, equipment.get(row.equipmentId))).sort((left, right) => left.fleet.localeCompare(right.fleet, undefined, { numeric: true }))
const candidates = rows.filter((row) => row.disposition === 'advance')
const planMaterial = candidates.map(({ equipmentEtag: _etag, ...candidate }) => candidate).sort((left, right) => left.equipmentId.localeCompare(right.equipmentId))
const fingerprint = createHash('sha256').update(JSON.stringify(planMaterial)).digest('hex')
const counts = {
    candidateJobsRead: jobs.length,
    equipmentAssessed: rows.length,
    advances: candidates.length,
    unchanged: rows.filter((row) => row.disposition === 'unchanged').length,
    blocked: rows.filter((row) => row.disposition === 'blocked').length,
    greenTreeSources: candidates.filter((row) => row.source === 'GreenTree closed Job story').length,
    approvedJobCardSources: candidates.filter((row) => row.source === 'approved Job Card').length,
    completeJobSources: candidates.filter((row) => row.source === 'Complete Job').length,
}
await mkdir(outputDirectory, { recursive: true })
const dateStamp = new Date().toISOString().slice(0, 10)
const reportPath = path.join(outputDirectory, `equipment-current-meter-reconciliation-${dateStamp}.csv`)
const planPath = path.join(outputDirectory, `equipment-current-meter-plan-${dateStamp}.json`)
await writeFile(reportPath, reportCsv(rows), 'utf8')
await writeFile(planPath, JSON.stringify({ generatedUtc: new Date().toISOString(), mode, environment: origin, fingerprint, counts, candidates }, null, 2), 'utf8')
process.stdout.write(`${JSON.stringify({ counts, fingerprint, reportPath, planPath }, null, 2)}\n`)
if (mode === 'plan') process.exit(0)
if (!approvedFingerprint || approvedFingerprint !== fingerprint) fail(`Apply requires --approve-fingerprint ${fingerprint}`)
if (!candidates.length) fail('There are no Equipment readings to advance.')
const rollbackDirectory = path.join(repositoryRoot, '.tmp')
const rollbackPath = path.join(rollbackDirectory, `equipment-current-meter-rollback-${dateStamp}.json`)
await mkdir(rollbackDirectory, { recursive: true })
await writeFile(rollbackPath, JSON.stringify({ capturedUtc: new Date().toISOString(), environment: origin, fingerprint, candidates: candidates.map((candidate) => ({
    equipmentId: candidate.equipmentId, fleet: candidate.fleet, priorHours: candidate.currentHours === '' ? null : candidate.currentHours,
    priorDate: candidate.currentDate || null, proposedHours: candidate.hours, proposedDate: candidate.date,
})) }, null, 2), 'utf8')
process.stdout.write(`Captured rollback snapshot at ${rollbackPath}.\n`)
for (let index = 0; index < candidates.length; index += 1) {
    await patchAndVerify(origin, token, candidates[index])
    if ((index + 1) % 25 === 0 || index + 1 === candidates.length) process.stdout.write(`Applied and verified ${index + 1} of ${candidates.length}.\n`)
}
process.stdout.write(`${JSON.stringify({ applied: candidates.length, verified: candidates.length, rollbackPath }, null, 2)}\n`)
