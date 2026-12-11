import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)
const repositoryRoot = path.resolve(import.meta.dirname, '..')
const reviewPath = path.join(repositoryRoot, 'outputs', '01a22ac5-8336-7643-999f-fcbbc065fb05', 'staff-greentree-match-review-2026-12-11.csv')
const apply = process.argv.includes('--apply')
const expectedApprovedCount = 30
const skippedStaffNames = new Set(['Test'])

async function loadEnvironment() {
    for (const name of ['.env', '.env.local', '.env.development.local']) {
        try {
            const text = await fs.readFile(path.join(repositoryRoot, name), 'utf8')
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

function parseCsv(text) {
    const rows = []
    let row = []
    let value = ''
    let quoted = false
    const source = String(text || '').replace(/^\uFEFF/, '')
    for (let index = 0; index < source.length; index += 1) {
        const character = source[index]
        if (quoted) {
            if (character === '"' && source[index + 1] === '"') {
                value += '"'
                index += 1
            } else if (character === '"') quoted = false
            else value += character
        } else if (character === '"') quoted = true
        else if (character === ',') {
            row.push(value)
            value = ''
        } else if (character === '\n') {
            row.push(value.replace(/\r$/, ''))
            rows.push(row)
            row = []
            value = ''
        } else value += character
    }
    if (value || row.length) {
        row.push(value)
        rows.push(row)
    }
    const headers = rows.shift() || []
    return rows.filter((cells) => cells.some((cell) => cell !== '')).map((cells) => Object.fromEntries(headers.map((header, index) => [header, cells[index] || ''])))
}

async function acquireUserToken(origin) {
    const azPython = 'C:\\Program Files\\Microsoft SDKs\\Azure\\CLI2\\python.exe'
    const { stdout } = await execFileAsync(azPython, [
        '-IBm', 'azure.cli',
        'account', 'get-access-token',
        '--resource', origin,
        '--query', 'accessToken',
        '--output', 'tsv',
    ], { windowsHide: true, maxBuffer: 2_000_000 })
    const token = stdout.trim()
    if (!token) throw new Error('Azure CLI returned no Dataverse user access token.')
    return token
}

async function fetchAllStaff(origin, token) {
    const url = new URL('/api/data/v9.2/gr_mechanics', origin)
    url.searchParams.set('$select', 'gr_mechanicid,gr_name,gr_surname,gr_greentreeemployeecode,statecode')
    const response = await fetch(url, { headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, Prefer: 'odata.maxpagesize=5000' } })
    if (!response.ok) throw new Error(`Dataverse Staff preflight failed (${response.status}): ${await response.text()}`)
    const body = await response.json()
    if (body['@odata.nextLink']) throw new Error('Unexpected Staff continuation page; backfill preflight must inspect the full directory.')
    return body.value || []
}

function requireEqual(actual, expected, message) {
    if (actual !== expected) throw new Error(`${message}: expected ${expected}, found ${actual}`)
}

function buildBatch(origin, rows) {
    const batchBoundary = `batch_${crypto.randomUUID()}`
    const changeBoundary = `changeset_${crypto.randomUUID()}`
    const lines = []
    lines.push(`--${batchBoundary}`)
    lines.push(`Content-Type: multipart/mixed;boundary=${changeBoundary}`)
    lines.push('')
    rows.forEach(({ current, desired }, index) => {
        lines.push(`--${changeBoundary}`)
        lines.push('Content-Type: application/http')
        lines.push('Content-Transfer-Encoding: binary')
        lines.push(`Content-ID: ${index + 1}`)
        lines.push('')
        lines.push(`PATCH ${origin}/api/data/v9.2/gr_mechanics(${current.gr_mechanicid}) HTTP/1.1`)
        lines.push('Accept: application/json')
        lines.push('Content-Type: application/json;type=entry')
        lines.push(`If-Match: ${current['@odata.etag']}`)
        lines.push('')
        lines.push(JSON.stringify({
            gr_surname: desired.surname,
            gr_greentreeemployeecode: desired.code,
        }))
    })
    lines.push(`--${changeBoundary}--`)
    lines.push(`--${batchBoundary}--`)
    lines.push('')
    return { boundary: batchBoundary, body: lines.join('\r\n') }
}

await loadEnvironment()
const origin = new URL(process.env.DATAVERSE_URL || process.env.VITE_DATAVERSE_URL).origin
const token = await acquireUserToken(origin)
const review = parseCsv(await fs.readFile(reviewPath, 'utf8'))
const approved = review.filter((row) => !skippedStaffNames.has(row['Current Staff Name'])).map((row) => ({
    id: row['Staff Record ID'].toLowerCase(),
    name: row['Current Staff Name'],
    code: row['Confirmed GreenTree Employee Code'].trim().toUpperCase(),
    surname: row['Confirmed Surname'].trim(),
}))

requireEqual(review.length, 31, 'Review row count changed')
requireEqual(approved.length, expectedApprovedCount, 'Approved row count changed')
requireEqual(new Set(approved.map((row) => row.id)).size, approved.length, 'Approved Staff IDs are not unique')
requireEqual(new Set(approved.map((row) => row.code)).size, approved.length, 'Approved GreenTree codes are not unique')
if (approved.some((row) => !row.code || !row.surname)) throw new Error('Every approved Staff row must have a GreenTree code and surname.')
const mark = approved.find((row) => row.name === 'Mark')
if (!mark || mark.code !== 'ANDREWS' || mark.surname !== 'Andrews') throw new Error('The approved Mark mapping is not ANDREWS / Andrews.')

const liveStaff = await fetchAllStaff(origin, token)
const liveById = new Map(liveStaff.map((row) => [row.gr_mechanicid.toLowerCase(), row]))
const changes = approved.map((desired) => {
    const current = liveById.get(desired.id)
    if (!current) throw new Error(`Staff record ${desired.name} (${desired.id}) no longer exists.`)
    if (current.gr_name !== desired.name) throw new Error(`Staff record ${desired.id} changed name from ${desired.name} to ${current.gr_name}.`)
    const existingCode = String(current.gr_greentreeemployeecode || '').trim().toUpperCase()
    const existingSurname = String(current.gr_surname || '').trim()
    if (existingCode && existingCode !== desired.code) throw new Error(`${desired.name} already has a different GreenTree code (${existingCode}).`)
    if (existingSurname && existingSurname !== desired.surname) throw new Error(`${desired.name} already has a different surname (${existingSurname}).`)
    if (!current['@odata.etag']) throw new Error(`${desired.name} has no row version for a safe update.`)
    return { current, desired }
}).filter(({ current, desired }) => String(current.gr_greentreeemployeecode || '').trim().toUpperCase() !== desired.code || String(current.gr_surname || '').trim() !== desired.surname)

if (!apply) {
    console.log(JSON.stringify({ mode: 'plan', reviewed: review.length, approved: approved.length, skipped: review.length - approved.length, changes: changes.length }, null, 2))
    process.exit(0)
}

if (changes.length) {
    const batch = buildBatch(origin, changes)
    const response = await fetch(`${origin}/api/data/v9.2/$batch`, {
        method: 'POST',
        headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
            'Content-Type': `multipart/mixed;boundary=${batch.boundary}`,
            'OData-MaxVersion': '4.0',
            'OData-Version': '4.0',
        },
        body: batch.body,
    })
    const responseText = await response.text()
    if (!response.ok || /HTTP\/1\.1\s+[45]\d\d/i.test(responseText)) {
        throw new Error(`Dataverse Staff batch failed (${response.status}): ${responseText}`)
    }
}

const verifiedStaff = new Map((await fetchAllStaff(origin, token)).map((row) => [row.gr_mechanicid.toLowerCase(), row]))
for (const desired of approved) {
    const verified = verifiedStaff.get(desired.id)
    requireEqual(String(verified?.gr_greentreeemployeecode || '').trim().toUpperCase(), desired.code, `${desired.name} GreenTree code verification failed`)
    requireEqual(String(verified?.gr_surname || '').trim(), desired.surname, `${desired.name} surname verification failed`)
    requireEqual(verified?.gr_name, desired.name, `${desired.name} short display name changed`)
}
const skipped = review.filter((row) => skippedStaffNames.has(row['Current Staff Name']))
for (const row of skipped) {
    const current = verifiedStaff.get(row['Staff Record ID'].toLowerCase())
    if (current?.gr_surname || current?.gr_greentreeemployeecode) throw new Error(`Skipped Staff row ${row['Current Staff Name']} was unexpectedly populated.`)
}

console.log(JSON.stringify({ mode: 'apply', approved: approved.length, changed: changes.length, verified: approved.length, skipped: skipped.length, shortNamesPreserved: approved.length }, null, 2))
