import fs from 'node:fs/promises'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { createRequire } from 'node:module'
import { promisify } from 'node:util'

const require = createRequire(import.meta.url)
const { fetchGreenTreeTimesheetsModifiedSince } = require('../api/services/greenTreeTimesheets')
const execFileAsync = promisify(execFile)
const repositoryRoot = path.resolve(import.meta.dirname, '..')
const startDate = '2026-10-20'
const modifiedSince = '2026-10-20T00:00:00'

async function loadEnvironment() {
    for (const name of ['.env', '.env.local', '.env.development.local']) {
        try {
            const text = await fs.readFile(path.join(repositoryRoot, name), 'utf8')
            for (const line of text.split(/\r?\n/)) {
                const match = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/)
                if (!match || process.env[match[1]]) continue
                process.env[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2')
            }
        } catch (error) { if (error?.code !== 'ENOENT') throw error }
    }
}

async function acquireUserToken(origin) {
    const azPython = 'C:\\Program Files\\Microsoft SDKs\\Azure\\CLI2\\python.exe'
    const { stdout } = await execFileAsync(azPython, ['-IBm', 'azure.cli', 'account', 'get-access-token', '--resource', origin, '--query', 'accessToken', '--output', 'tsv'], { windowsHide: true, maxBuffer: 2_000_000 })
    if (!stdout.trim()) throw new Error('Azure CLI returned no Dataverse user token.')
    return stdout.trim()
}

async function mappedStaff(origin, token) {
    const url = new URL('/api/data/v9.2/gr_mechanics', origin)
    url.searchParams.set('$select', 'gr_mechanicid,gr_name,gr_surname,gr_greentreeemployeecode')
    url.searchParams.set('$filter', 'statecode eq 0 and gr_greentreeemployeecode ne null')
    url.searchParams.set('$orderby', 'gr_greentreeemployeecode asc')
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', Prefer: 'odata.maxpagesize=5000' } })
    if (!response.ok) throw new Error(`Dataverse Staff read failed (${response.status}).`)
    const body = await response.json()
    if (body['@odata.nextLink']) throw new Error('Staff preview exceeded one bounded Dataverse page.')
    return (body.value || []).map((row) => ({
        name: [row.gr_name, row.gr_surname].filter(Boolean).join(' ').trim(),
        employeeCode: String(row.gr_greentreeemployeecode || '').trim().toUpperCase(),
    }))
}

async function mapWithConcurrency(items, limit, worker) {
    const results = new Array(items.length)
    let cursor = 0
    async function run() {
        while (cursor < items.length) {
            const index = cursor++
            results[index] = await worker(items[index])
        }
    }
    await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run))
    return results
}

await loadEnvironment()
const origin = new URL(process.env.DATAVERSE_URL || process.env.VITE_DATAVERSE_URL).origin
const staff = await mappedStaff(origin, await acquireUserToken(origin))
const results = await mapWithConcurrency(staff, 3, async (person) => {
    try {
        const timesheets = await fetchGreenTreeTimesheetsModifiedSince(person.employeeCode, modifiedSince)
        const lines = timesheets.flatMap((timesheet) => timesheet.lines).filter((line) => line.workDate >= startDate)
        return {
            ...person,
            timesheets: timesheets.length,
            lines: lines.length,
            jobs: new Set(lines.map((line) => line.jobNumber)).size,
            hours: Math.round(lines.reduce((total, line) => total + line.hours, 0) * 100) / 100,
            workCentres: [...new Set(lines.map((line) => line.workCentre).filter(Boolean))].sort(),
            activityCodes: [...new Set(lines.map((line) => line.activityCode).filter(Boolean))].sort(),
        }
    } catch (error) {
        return { ...person, failed: true, error: error instanceof Error ? error.message : 'Preview failed.' }
    }
})

console.log(JSON.stringify({
    mode: 'preview',
    startDate,
    staff: staff.length,
    succeeded: results.filter((row) => !row.failed).length,
    failed: results.filter((row) => row.failed).length,
    timesheets: results.reduce((total, row) => total + Number(row.timesheets || 0), 0),
    lines: results.reduce((total, row) => total + Number(row.lines || 0), 0),
    technicianJobPairs: results.reduce((total, row) => total + Number(row.jobs || 0), 0),
    hours: Math.round(results.reduce((total, row) => total + Number(row.hours || 0), 0) * 100) / 100,
    workCentres: [...new Set(results.flatMap((row) => row.workCentres || []))].sort(),
    activityCodes: [...new Set(results.flatMap((row) => row.activityCodes || []))].sort(),
    results,
}, null, 2))
