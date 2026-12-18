const GUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const JOB_NUMBER = /^(?=.*\d)[A-Z0-9-]{1,100}$/
const STAFF_ENTITY_SET = 'gr_mechanics'
const SUMMARY_ENTITY_SET = 'gr_greentreejoblabours'

const normalizeGuid = (value) => String(value || '').trim().toLowerCase()
const normalizeJob = (value) => String(value || '').trim().toUpperCase()
const escapeOData = (value) => String(value).replaceAll("'", "''")

function withLabour(item, greenTreeLabour) {
    const { technicianId: _privateTechnicianId, ...publicItem } = item
    return { ...publicItem, greenTreeLabour }
}

function batches(values, size) {
    const result = []
    for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size))
    return result
}

async function fetchRows(url, authorization, fetchImpl = fetch) {
    const origin = new URL(url).origin
    const rows = []
    const visited = new Set()
    let next = url
    while (next) {
        const page = new URL(next, url)
        if (page.origin !== origin || visited.has(page.href) || visited.size >= 20) throw new Error('GreenTree labour pagination could not be verified.')
        visited.add(page.href)
        const response = await fetchImpl(page, {
            headers: { Authorization: authorization, Accept: 'application/json' },
            redirect: 'error',
            signal: AbortSignal.timeout(20_000),
        })
        if (!response.ok) throw new Error('GreenTree labour could not be read from Dataverse.')
        const body = await response.json()
        if (!Array.isArray(body?.value)) throw new Error('GreenTree labour returned an incomplete Dataverse response.')
        rows.push(...body.value)
        next = body['@odata.nextLink'] || ''
    }
    return rows
}

async function loadMappedStaff({ origin, authorization, technicianIds, fetchImpl }) {
    const mapped = new Set()
    for (const group of batches(technicianIds, 20)) {
        const url = new URL(`/api/data/v9.2/${STAFF_ENTITY_SET}`, origin)
        url.searchParams.set('$select', 'gr_mechanicid,gr_greentreeemployeecode')
        url.searchParams.set('$filter', `statecode eq 0 and (${group.map((id) => `gr_mechanicid eq ${id}`).join(' or ')})`)
        const rows = await fetchRows(url.href, authorization, fetchImpl)
        rows.forEach((row) => {
            const id = normalizeGuid(row.gr_mechanicid)
            if (GUID.test(id) && String(row.gr_greentreeemployeecode || '').trim()) mapped.add(id)
        })
    }
    return mapped
}

async function loadSummaries({ origin, authorization, pairs, fetchImpl }) {
    const summaries = new Map()
    for (const group of batches(pairs, 15)) {
        const url = new URL(`/api/data/v9.2/${SUMMARY_ENTITY_SET}`, origin)
        url.searchParams.set('$select', '_gr_staff_value,gr_jobnumber,gr_totalhours,gr_linecount,gr_firstworkdate,gr_latestworkdate,gr_haslabour,gr_lastsynchronisedon')
        url.searchParams.set('$filter', `statecode eq 0 and (${group.map(({ technicianId, jobNumber }) => `(_gr_staff_value eq ${technicianId} and gr_jobnumber eq '${escapeOData(jobNumber)}')`).join(' or ')})`)
        const rows = await fetchRows(url.href, authorization, fetchImpl)
        rows.forEach((row) => {
            const technicianId = normalizeGuid(row._gr_staff_value)
            const jobNumber = normalizeJob(row.gr_jobnumber)
            if (GUID.test(technicianId) && JOB_NUMBER.test(jobNumber)) summaries.set(`${technicianId}:${jobNumber}`, row)
        })
    }
    return summaries
}

async function enrichGreenTreeJobLabour({ items, origin, authorization, fetchImpl }) {
    if (!Array.isArray(items) || !items.length) return items || []
    const candidates = items.map((item) => ({ item, technicianId: normalizeGuid(item.technicianId), jobNumber: normalizeJob(item.jobNumber) }))
    const technicianIds = [...new Set(candidates.filter(({ technicianId }) => GUID.test(technicianId)).map(({ technicianId }) => technicianId))]
    if (!technicianIds.length) return candidates.map(({ item }) => withLabour(item, { status: 'unmapped' }))

    const mapped = await loadMappedStaff({ origin, authorization, technicianIds, fetchImpl })
    const pairs = [...new Map(candidates
        .filter(({ technicianId, jobNumber }) => mapped.has(technicianId) && JOB_NUMBER.test(jobNumber))
        .map(({ technicianId, jobNumber }) => [`${technicianId}:${jobNumber}`, { technicianId, jobNumber }])).values()]
    const summaries = pairs.length ? await loadSummaries({ origin, authorization, pairs, fetchImpl }) : new Map()

    return candidates.map(({ item, technicianId, jobNumber }) => {
        if (!GUID.test(technicianId) || !mapped.has(technicianId)) return withLabour(item, { status: 'unmapped' })
        const summary = summaries.get(`${technicianId}:${jobNumber}`)
        const totalHours = Number(summary?.gr_totalhours || 0)
        if (!summary || summary.gr_haslabour !== true || !Number.isFinite(totalHours) || totalHours <= 0) return withLabour(item, { status: 'none' })
        return withLabour(item, {
            status: 'found', totalHours, lineCount: Number(summary.gr_linecount || 0),
            firstWorkDate: summary.gr_firstworkdate || undefined,
            latestWorkDate: summary.gr_latestworkdate || undefined,
            lastSynchronizedOn: summary.gr_lastsynchronisedon || undefined,
        })
    })
}

async function enrichGreenTreeJobLabourSafely(options) {
    try { return await enrichGreenTreeJobLabour(options) }
    catch { return (options.items || []).map((item) => withLabour(item, { status: 'unavailable' })) }
}

module.exports = {
    enrichGreenTreeJobLabour,
    enrichGreenTreeJobLabourSafely,
    _test: { GUID, JOB_NUMBER, STAFF_ENTITY_SET, SUMMARY_ENTITY_SET, fetchRows, loadMappedStaff, loadSummaries },
}
