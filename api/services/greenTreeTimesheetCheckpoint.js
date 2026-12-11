const { createHash } = require('node:crypto')
const { TableClient } = require('@azure/data-tables')

const PARTITION_KEY = 'greentree-timesheets'
const DEFAULT_TABLE = 'GreenTreeSyncState'
const DEFAULT_START_AT = '2026-10-20T00:00:00+13:00'
const LEASE_MS = 10 * 60_000
const OVERLAP_MS = 5 * 60_000

function checkpointRowKey(employeeCode) {
    return createHash('sha256').update(String(employeeCode).trim().toUpperCase(), 'utf8').digest('hex')
}

function modifiedSinceFor(entity, startAt = DEFAULT_START_AT) {
    const lastSuccessfulAt = Date.parse(entity?.lastSuccessfulAt || '')
    const floor = Date.parse(startAt)
    if (!Number.isFinite(floor)) throw new Error('The GreenTree timesheet start date is invalid.')
    return new Date(Math.max(floor, Number.isFinite(lastSuccessfulAt) ? lastSuccessfulAt - OVERLAP_MS : floor)).toISOString()
}

class AzureGreenTreeTimesheetCheckpointStore {
    constructor(table, startAt = DEFAULT_START_AT) {
        this.table = table
        this.startAt = startAt
        this.ready = null
    }

    async ensureTable() {
        if (!this.ready) this.ready = this.table.createTable().catch((error) => {
            if (error?.statusCode !== 409) throw error
        })
        await this.ready
    }

    async begin(employeeCode, now = Date.now()) {
        await this.ensureTable()
        const rowKey = checkpointRowKey(employeeCode)
        let current
        try { current = await this.table.getEntity(PARTITION_KEY, rowKey) }
        catch (error) { if (error?.statusCode !== 404) throw error }
        if (Date.parse(current?.leaseUntil || '') > now) return { skipped: true, reason: 'running', employeeCode }
        const lease = {
            partitionKey: PARTITION_KEY,
            rowKey,
            employeeCode: String(employeeCode).trim().toUpperCase(),
            lastSuccessfulAt: current?.lastSuccessfulAt || '',
            leaseUntil: new Date(now + LEASE_MS).toISOString(),
        }
        try {
            const response = current
                ? await this.table.updateEntity(lease, 'Replace', { etag: current.etag })
                : await this.table.createEntity(lease)
            return {
                skipped: false,
                employeeCode: lease.employeeCode,
                checkedThrough: new Date(now).toISOString(),
                modifiedSince: modifiedSinceFor(current, this.startAt),
                lastSuccessfulAt: current?.lastSuccessfulAt || '',
                rowKey,
                etag: response.etag,
            }
        } catch (error) {
            if (error?.statusCode === 409 || error?.statusCode === 412) return { skipped: true, reason: 'running', employeeCode }
            throw error
        }
    }

    async complete(run) {
        await this.table.updateEntity({
            partitionKey: PARTITION_KEY,
            rowKey: run.rowKey,
            employeeCode: run.employeeCode,
            lastSuccessfulAt: run.checkedThrough,
            leaseUntil: '',
        }, 'Replace', { etag: run.etag })
    }

    async fail(run) {
        try {
            await this.table.updateEntity({
                partitionKey: PARTITION_KEY,
                rowKey: run.rowKey,
                employeeCode: run.employeeCode,
                lastSuccessfulAt: run.lastSuccessfulAt || '',
                leaseUntil: '',
            }, 'Merge', { etag: run.etag })
        } catch (error) {
            if (![404, 409, 412].includes(error?.statusCode)) throw error
        }
    }
}

let cachedStore
function getGreenTreeTimesheetCheckpointStore() {
    if (cachedStore !== undefined) return cachedStore
    const connectionString = String(process.env.AZURE_STORAGE_CONNECTION_STRING || '').trim()
    if (!connectionString) return (cachedStore = null)
    const table = TableClient.fromConnectionString(connectionString, String(process.env.GREENTREE_SYNC_TABLE_NAME || DEFAULT_TABLE).trim())
    return (cachedStore = new AzureGreenTreeTimesheetCheckpointStore(
        table,
        String(process.env.GREENTREE_TIMESHEET_START_AT || DEFAULT_START_AT).trim(),
    ))
}

function resetGreenTreeTimesheetCheckpointStore() { cachedStore = undefined }

module.exports = {
    getGreenTreeTimesheetCheckpointStore,
    resetGreenTreeTimesheetCheckpointStore,
    AzureGreenTreeTimesheetCheckpointStore,
    _test: { PARTITION_KEY, DEFAULT_TABLE, DEFAULT_START_AT, LEASE_MS, OVERLAP_MS, checkpointRowKey, modifiedSinceFor },
}
