import fs from 'node:fs/promises'
import path from 'node:path'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { getGreenTreeDataverseApplicationToken } = require('../api/services/dataverseApplicationToken')
const { getGreenTreeTimesheetCheckpointStore } = require('../api/services/greenTreeTimesheetCheckpoint')
const { synchronizeGreenTreeTimesheets } = require('../api/services/greenTreeTimesheetSync')
const repositoryRoot = path.resolve(import.meta.dirname, '..')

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

await loadEnvironment()
if (!process.argv.includes('--apply')) {
    console.log(JSON.stringify({ mode: 'plan', applied: false, message: 'Run preview-greentree-timesheet-import.mjs first, then pass --apply to import.' }, null, 2))
    process.exit(0)
}

const origin = new URL(process.env.DATAVERSE_URL || process.env.VITE_DATAVERSE_URL).origin
const checkpointStore = getGreenTreeTimesheetCheckpointStore()
if (!checkpointStore) throw new Error('AZURE_STORAGE_CONNECTION_STRING is required for resumable timesheet synchronization.')
const token = await getGreenTreeDataverseApplicationToken()
const result = await synchronizeGreenTreeTimesheets({
    dataverseOrigin: origin,
    authorization: `Bearer ${token}`,
    checkpointStore,
    concurrency: 3,
})
console.log(JSON.stringify({ mode: 'apply', ...result }, null, 2))
if (result.failed) process.exitCode = 2
