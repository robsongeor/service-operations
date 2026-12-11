const { createHash, randomUUID } = require('node:crypto')

const LINE_ENTITY_SET = 'gr_greentreetimesheetlines'
const SUMMARY_ENTITY_SET = 'gr_greentreejoblabours'
const STAFF_ENTITY_SET = 'gr_mechanics'
const DEFAULT_START_DATE = '2026-10-20'

function sourceKey(...values) {
    return createHash('sha256').update(values.join('|'), 'utf8').digest('hex')
}

function escapeODataString(value) { return String(value).replaceAll("'", "''") }
function alternateKeyUrl(origin, entitySet, keyName, value) {
    return `${origin}/api/data/v9.2/${entitySet}(${keyName}='${escapeODataString(value)}')`
}

async function dataverseRequest(url, authorization, options = {}) {
    const response = await (options.fetchImpl || fetch)(url, {
        method: options.method || 'GET',
        headers: {
            Authorization: authorization,
            Accept: 'application/json',
            ...(options.body ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
            ...(options.headers || {}),
        },
        body: options.body ? JSON.stringify(options.body) : undefined,
    })
    if (!response.ok) {
        const body = await response.text().catch(() => '')
        const error = new Error(`Dataverse request failed (${response.status}).`)
        error.status = response.status
        error.detail = body.slice(0, 1000)
        throw error
    }
    if (response.status === 204) return null
    return response.json()
}

async function fetchAllRows(url, authorization, options = {}) {
    const rows = []
    const visited = new Set()
    let next = url
    while (next) {
        const normalized = new URL(next, url).toString()
        if (visited.has(normalized) || visited.size >= (options.maxPages || 100)) throw new Error('Dataverse pagination did not complete safely.')
        visited.add(normalized)
        const body = await dataverseRequest(normalized, authorization, options)
        if (!Array.isArray(body?.value)) throw new Error('Dataverse returned an incomplete collection response.')
        rows.push(...body.value)
        next = body['@odata.nextLink'] || ''
    }
    return rows
}

async function loadMappedActiveStaff({ origin, authorization, fetchImpl }) {
    const url = new URL(`/api/data/v9.2/${STAFF_ENTITY_SET}`, origin)
    url.searchParams.set('$select', 'gr_mechanicid,gr_name,gr_surname,gr_greentreeemployeecode')
    url.searchParams.set('$filter', 'statecode eq 0 and gr_greentreeemployeecode ne null')
    url.searchParams.set('$orderby', 'gr_greentreeemployeecode asc')
    const rows = await fetchAllRows(url.toString(), authorization, { fetchImpl })
    const codes = new Set()
    return rows.map((row) => ({
        staffId: String(row.gr_mechanicid || '').toLowerCase(),
        displayName: [row.gr_name, row.gr_surname].filter(Boolean).join(' ').trim(),
        employeeCode: String(row.gr_greentreeemployeecode || '').trim().toUpperCase(),
    })).filter((row) => {
        if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(row.staffId) || !row.employeeCode || codes.has(row.employeeCode)) return false
        codes.add(row.employeeCode)
        return true
    })
}

async function existingTimesheetLines({ origin, authorization, employeeCode, timesheetOid, fetchImpl }) {
    const url = new URL(`/api/data/v9.2/${LINE_ENTITY_SET}`, origin)
    url.searchParams.set('$select', 'gr_greentreetimesheetlineid,gr_sourcekey,gr_jobnumber,statecode')
    url.searchParams.set('$filter', `gr_employeecode eq '${escapeODataString(employeeCode)}' and gr_timesheetoid eq '${escapeODataString(timesheetOid)}'`)
    return fetchAllRows(url.toString(), authorization, { fetchImpl })
}

function linePatch({ origin, staff, timesheet, line, synchronizedOn }) {
    const name = `${staff.employeeCode} · ${line.jobNumber} · ${line.workDate}`.slice(0, 200)
    return {
        url: alternateKeyUrl(origin, LINE_ENTITY_SET, 'gr_sourcekey', line.sourceKey),
        headers: { Prefer: 'return=minimal' },
        body: {
            gr_name: name,
            gr_sourcekey: line.sourceKey,
            gr_timesheetoid: timesheet.timesheetOid,
            gr_lineoid: line.lineOid || null,
            gr_employeecode: staff.employeeCode,
            gr_jobnumber: line.jobNumber,
            gr_weekendingdate: timesheet.weekEndingDate || null,
            gr_workdate: line.workDate,
            gr_hours: line.hours,
            gr_workcentre: line.workCentre || null,
            gr_activitycode: line.activityCode || null,
            gr_standardtext: line.standardText || null,
            gr_timesheetedition: timesheet.timesheetEdition,
            gr_lineedition: line.lineEdition,
            gr_sourcemodifiedtimestamp: timesheet.modifiedTimeStamp || null,
            gr_lastsynchronisedon: synchronizedOn,
            'gr_Staff@odata.bind': `/${STAFF_ENTITY_SET}(${staff.staffId})`,
            statecode: 0,
            statuscode: 1,
        },
    }
}

function deactivateLinePatch({ origin, id, synchronizedOn }) {
    return {
        url: `${origin}/api/data/v9.2/${LINE_ENTITY_SET}(${id})`,
        headers: { 'If-Match': '*', Prefer: 'return=minimal' },
        body: { statecode: 1, statuscode: 2, gr_lastsynchronisedon: synchronizedOn },
    }
}

async function submitPatchBatch({ origin, authorization, patches, fetchImpl }) {
    for (const group of batches(patches, 50)) {
        const batchBoundary = `batch_${randomUUID()}`
        const changeBoundary = `changeset_${randomUUID()}`
        const lines = [`--${batchBoundary}`, `Content-Type: multipart/mixed;boundary=${changeBoundary}`, '']
        group.forEach((patch, index) => {
            lines.push(`--${changeBoundary}`, 'Content-Type: application/http', 'Content-Transfer-Encoding: binary', `Content-ID: ${index + 1}`, '')
            lines.push(`PATCH ${patch.url} HTTP/1.1`, 'Accept: application/json', 'Content-Type: application/json;type=entry')
            Object.entries(patch.headers || {}).forEach(([name, value]) => lines.push(`${name}: ${value}`))
            lines.push('', JSON.stringify(patch.body))
        })
        lines.push(`--${changeBoundary}--`, `--${batchBoundary}--`, '')
        const response = await (fetchImpl || fetch)(`${origin}/api/data/v9.2/$batch`, {
            method: 'POST',
            headers: {
                Authorization: authorization,
                Accept: 'application/json',
                'Content-Type': `multipart/mixed;boundary=${batchBoundary}`,
                'OData-MaxVersion': '4.0',
                'OData-Version': '4.0',
            },
            body: lines.join('\r\n'),
        })
        const body = await response.text()
        if (!response.ok || /HTTP\/1\.1\s+[45]\d\d/i.test(body)) {
            const error = new Error(`Dataverse timesheet batch failed (${response.status}).`)
            error.status = response.status
            error.detail = body.slice(0, 2000)
            throw error
        }
    }
}

function batches(values, size) {
    const result = []
    for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size))
    return result
}

async function activeLinesForJobs({ origin, authorization, employeeCode, jobNumbers, fetchImpl }) {
    const rows = []
    for (const batch of batches(jobNumbers, 15)) {
        const url = new URL(`/api/data/v9.2/${LINE_ENTITY_SET}`, origin)
        const jobs = batch.map((jobNumber) => `gr_jobnumber eq '${escapeODataString(jobNumber)}'`).join(' or ')
        url.searchParams.set('$select', 'gr_jobnumber,gr_workdate,gr_hours,gr_sourcemodifiedtimestamp')
        url.searchParams.set('$filter', `statecode eq 0 and gr_employeecode eq '${escapeODataString(employeeCode)}' and (${jobs})`)
        rows.push(...await fetchAllRows(url.toString(), authorization, { fetchImpl }))
    }
    return rows
}

function summaryPatch({ origin, staff, jobNumber, lines, synchronizedOn }) {
    const dates = lines.map((line) => String(line.gr_workdate || '')).filter(Boolean).sort()
    const hours = Math.round(lines.reduce((total, line) => total + Number(line.gr_hours || 0), 0) * 10_000) / 10_000
    const latestSourceModified = lines.map((line) => String(line.gr_sourcemodifiedtimestamp || '')).filter(Boolean).sort().at(-1) || null
    const key = sourceKey(staff.employeeCode, jobNumber)
    return { summary: { jobNumber, totalHours: hours, lineCount: lines.length, firstWorkDate: dates[0] || null, latestWorkDate: dates.at(-1) || null }, patch: {
        url: alternateKeyUrl(origin, SUMMARY_ENTITY_SET, 'gr_sourcekey', key),
        headers: { Prefer: 'return=minimal' },
        body: {
            gr_name: `${staff.employeeCode} · ${jobNumber}`.slice(0, 200),
            gr_sourcekey: key,
            gr_employeecode: staff.employeeCode,
            gr_jobnumber: jobNumber,
            gr_totalhours: hours,
            gr_linecount: lines.length,
            gr_firstworkdate: dates[0] || null,
            gr_latestworkdate: dates.at(-1) || null,
            gr_latestsourcemodifiedtimestamp: latestSourceModified,
            gr_lastsynchronisedon: synchronizedOn,
            gr_haslabour: lines.length > 0 && hours > 0,
            'gr_Staff@odata.bind': `/${STAFF_ENTITY_SET}(${staff.staffId})`,
            statecode: 0,
            statuscode: 1,
        },
    } }
}

async function applyGreenTreeTimesheets({
    origin,
    authorization,
    staff,
    timesheets,
    synchronizedOn = new Date().toISOString(),
    startDate = DEFAULT_START_DATE,
    fetchImpl,
}) {
    const affectedJobs = new Set()
    const linePatches = []
    let upsertedLines = 0
    let deactivatedLines = 0
    for (const timesheet of timesheets) {
        if (timesheet.employeeCode !== staff.employeeCode) throw new Error('GreenTree returned a timesheet for the wrong employee.')
        const existing = await existingTimesheetLines({ origin, authorization, employeeCode: staff.employeeCode, timesheetOid: timesheet.timesheetOid, fetchImpl })
        const currentLines = timesheet.lines.filter((line) => line.workDate >= startDate)
        const currentKeys = new Set(currentLines.map((line) => line.sourceKey))
        existing.forEach((line) => { if (line.gr_jobnumber) affectedJobs.add(String(line.gr_jobnumber).toUpperCase()) })
        for (const line of currentLines) {
            affectedJobs.add(line.jobNumber)
            linePatches.push(linePatch({ origin, staff, timesheet, line, synchronizedOn }))
            upsertedLines++
        }
        for (const line of existing) {
            if (currentKeys.has(String(line.gr_sourcekey || '')) || line.statecode === 1) continue
            linePatches.push(deactivateLinePatch({ origin, id: line.gr_greentreetimesheetlineid, synchronizedOn }))
            deactivatedLines++
        }
    }
    await submitPatchBatch({ origin, authorization, patches: linePatches, fetchImpl })
    const jobNumbers = [...affectedJobs].sort()
    const allLines = jobNumbers.length
        ? await activeLinesForJobs({ origin, authorization, employeeCode: staff.employeeCode, jobNumbers, fetchImpl })
        : []
    const byJob = new Map(jobNumbers.map((jobNumber) => [jobNumber, []]))
    allLines.forEach((line) => byJob.get(String(line.gr_jobnumber || '').toUpperCase())?.push(line))
    const summaries = []
    const summaryPatches = []
    for (const jobNumber of jobNumbers) {
        const result = summaryPatch({ origin, staff, jobNumber, lines: byJob.get(jobNumber), synchronizedOn })
        summaries.push(result.summary)
        summaryPatches.push(result.patch)
    }
    await submitPatchBatch({ origin, authorization, patches: summaryPatches, fetchImpl })
    return { timesheets: timesheets.length, upsertedLines, deactivatedLines, summaries }
}

module.exports = {
    loadMappedActiveStaff,
    applyGreenTreeTimesheets,
    _test: {
        sourceKey,
        escapeODataString,
        alternateKeyUrl,
        fetchAllRows,
        submitPatchBatch,
        DEFAULT_START_DATE,
        LINE_ENTITY_SET,
        SUMMARY_ENTITY_SET,
        STAFF_ENTITY_SET,
    },
}
