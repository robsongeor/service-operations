const { fetchGreenTreeTimesheetsModifiedSince } = require('./greenTreeTimesheets')
const { loadMappedActiveStaff, applyGreenTreeTimesheets } = require('./greenTreeTimesheetDataverse')
const { getGreenTreeTimesheetCheckpointStore } = require('./greenTreeTimesheetCheckpoint')

const DEFAULT_START_DATE = '2026-10-20'

function formatGreenTreeModifiedSince(timestamp) {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Pacific/Auckland', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(timestamp)).map((part) => [part.type, part.value]))
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`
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
    await Promise.all(Array.from({ length: Math.min(Math.max(1, limit), items.length) }, run))
    return results
}

async function synchronizeGreenTreeTimesheets({
    dataverseOrigin,
    authorization,
    checkpointStore = getGreenTreeTimesheetCheckpointStore(),
    concurrency = 3,
    fetchImpl,
    fetchTimesheets = fetchGreenTreeTimesheetsModifiedSince,
    loadStaff = loadMappedActiveStaff,
    applyTimesheets = applyGreenTreeTimesheets,
}) {
    if (!checkpointStore) throw new Error('GreenTree timesheet checkpoint storage is not configured.')
    const staff = await loadStaff({ origin: dataverseOrigin, authorization, fetchImpl })
    const results = await mapWithConcurrency(staff, concurrency, async (person) => {
        let run
        try {
            run = await checkpointStore.begin(person.employeeCode)
            if (run.skipped) return { employeeCode: person.employeeCode, displayName: person.displayName, skipped: true, reason: run.reason }
            const timesheets = await fetchTimesheets(person.employeeCode, formatGreenTreeModifiedSince(run.modifiedSince), { fetchImpl })
            const applied = await applyTimesheets({
                origin: dataverseOrigin,
                authorization,
                staff: person,
                timesheets,
                synchronizedOn: run.checkedThrough,
                startDate: DEFAULT_START_DATE,
                fetchImpl,
            })
            await checkpointStore.complete(run)
            return { employeeCode: person.employeeCode, displayName: person.displayName, checkedThrough: run.checkedThrough, ...applied }
        } catch (error) {
            if (run && !run.skipped) await checkpointStore.fail(run).catch(() => undefined)
            return { employeeCode: person.employeeCode, displayName: person.displayName, failed: true, error: error instanceof Error ? error.message : 'Timesheet synchronization failed.' }
        }
    })
    return {
        staff: staff.length,
        succeeded: results.filter((result) => !result.failed && !result.skipped).length,
        failed: results.filter((result) => result.failed).length,
        skipped: results.filter((result) => result.skipped).length,
        timesheets: results.reduce((total, result) => total + Number(result.timesheets || 0), 0),
        upsertedLines: results.reduce((total, result) => total + Number(result.upsertedLines || 0), 0),
        deactivatedLines: results.reduce((total, result) => total + Number(result.deactivatedLines || 0), 0),
        summaries: results.reduce((total, result) => total + Number(result.summaries?.length || 0), 0),
        results,
    }
}

module.exports = { synchronizeGreenTreeTimesheets, _test: { DEFAULT_START_DATE, formatGreenTreeModifiedSince, mapWithConcurrency } }
