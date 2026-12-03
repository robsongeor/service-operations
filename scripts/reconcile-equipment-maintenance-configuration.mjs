import { createHash, randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const repositoryRoot = path.resolve(import.meta.dirname, '..')
const DEFAULT_SOURCE = path.join(repositoryRoot, '.tmp', 'equipment-model-reviewed-classifications.json')
const DEFAULT_REPORT_DIRECTORY = path.join(repositoryRoot, 'reports')
const POWER_TYPES = { ICE: 122830000, ELECTRIC: 122830001 }
const SERVICE_PROGRAMMES = { ICE_STANDARD: 122830000, ELECTRIC_STANDARD: 122830001 }
const MAINTENANCE_PROFILES = { HIGH_USAGE: 122830000, STANDARD: 122830001, LOW_USAGE: 122830002, CUSTOM: 122830003 }
const SERVICE_TYPES = { A: 122830000, B: 122830001, C: 122830002 }
const VALID_PROFILES = new Set(Object.values(MAINTENANCE_PROFILES))
const REPORT_DATE = '2026-12-02'

const argumentsByName = new Map()
for (let index = 2; index < process.argv.length; index += 1) {
    const value = process.argv[index]
    if (!value.startsWith('--')) continue
    const next = process.argv[index + 1]
    argumentsByName.set(value.slice(2), next && !next.startsWith('--') ? process.argv[++index] : true)
}

const mode = String(argumentsByName.get('mode') || 'plan').toLowerCase()
const scope = String(argumentsByName.get('scope') || 'reviewed-classification').toLowerCase()
const sourcePath = path.resolve(String(argumentsByName.get('source') || DEFAULT_SOURCE))
const reportDirectory = path.resolve(String(argumentsByName.get('report-directory') || DEFAULT_REPORT_DIRECTORY))
const approvedFingerprint = String(argumentsByName.get('confirm-plan') || '').trim().toLowerCase()
if (!['plan', 'apply'].includes(mode)) fail('Mode must be plan or apply.')
if (!['reviewed-classification', 'electric-standard-intervals'].includes(scope)) {
    fail('Scope must be reviewed-classification or electric-standard-intervals.')
}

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

function acquireDelegatedDataverseToken(origin) {
    const executable = process.platform === 'win32' ? process.env.ComSpec || 'cmd.exe' : 'az'
    const cliArguments = ['account', 'get-access-token', '--resource', origin, '--output', 'json']
    const launchArguments = process.platform === 'win32' ? ['/d', '/s', '/c', 'az', ...cliArguments] : cliArguments
    try {
        const output = execFileSync(executable, launchArguments, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
        const token = JSON.parse(output)?.accessToken
        if (typeof token === 'string' && token) return token
    } catch {
        // Return one redacted error below; never print CLI output or the token.
    }
    fail('A delegated Dataverse token could not be obtained from the current Azure CLI session.')
}

async function fetchAll(origin, token, collection, query) {
    const rows = []
    let url = `${origin}/api/data/v9.2/${collection}?${new URLSearchParams(query)}`
    while (url) {
        const response = await fetch(url, {
            headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', Prefer: 'odata.maxpagesize=5000' },
        })
        if (!response.ok) fail(`Dataverse ${collection} read failed (${response.status}).`)
        const body = await response.json()
        rows.push(...(body.value || []))
        url = body['@odata.nextLink'] || ''
    }
    return rows
}

function normalizedText(value) {
    return String(value || '').trim().replace(/\s+/g, ' ')
}

function sourceText(value, placeholder) {
    const text = normalizedText(value)
    return text === placeholder ? '' : text
}

function equipmentKey(make, model) {
    return `${normalizedText(make).toLocaleLowerCase('en-NZ')}\u0000${normalizedText(model).toLocaleLowerCase('en-NZ')}`
}

function profileLabel(value) {
    return ({
        [MAINTENANCE_PROFILES.HIGH_USAGE]: 'High Usage',
        [MAINTENANCE_PROFILES.STANDARD]: 'Standard',
        [MAINTENANCE_PROFILES.LOW_USAGE]: 'Low Usage',
        [MAINTENANCE_PROFILES.CUSTOM]: 'Custom',
    })[value] || 'Standard (defaulted)'
}

function configurationFor(classification, equipment) {
    const electric = classification.powerType === 'Electric'
    const profile = VALID_PROFILES.has(equipment.gr_maintenanceprofile)
        ? equipment.gr_maintenanceprofile
        : MAINTENANCE_PROFILES.STANDARD
    const activeTypes = electric ? [SERVICE_TYPES.A, SERVICE_TYPES.C] : [SERVICE_TYPES.A, SERVICE_TYPES.B, SERVICE_TYPES.C]
    const hours = electric
        ? { [SERVICE_TYPES.A]: 500, [SERVICE_TYPES.C]: 3000 }
        : { [SERVICE_TYPES.A]: 250, [SERVICE_TYPES.B]: 1000, [SERVICE_TYPES.C]: 2000 }
    const standardMonths = electric
        ? { [SERVICE_TYPES.A]: 6, [SERVICE_TYPES.C]: 36 }
        : { [SERVICE_TYPES.A]: 6, [SERVICE_TYPES.B]: 24, [SERVICE_TYPES.C]: 48 }
    const multiplier = profile === MAINTENANCE_PROFILES.HIGH_USAGE ? 0.5
        : profile === MAINTENANCE_PROFILES.LOW_USAGE ? 2
            : 1
    const customDays = {
        [SERVICE_TYPES.A]: equipment.gr_customaintervaldays,
        [SERVICE_TYPES.B]: equipment.gr_custombintervaldays,
        [SERVICE_TYPES.C]: equipment.gr_customcintervaldays,
    }
    const levels = Object.fromEntries(activeTypes.map((serviceType) => [serviceType, {
        hours: hours[serviceType],
        interval: profile === MAINTENANCE_PROFILES.CUSTOM
            ? { unit: 'days', value: Number(customDays[serviceType] || 0) }
            : { unit: 'months', value: standardMonths[serviceType] * multiplier },
    }]))
    return {
        powerType: electric ? POWER_TYPES.ELECTRIC : POWER_TYPES.ICE,
        serviceProgramme: electric ? SERVICE_PROGRAMMES.ELECTRIC_STANDARD : SERVICE_PROGRAMMES.ICE_STANDARD,
        maintenanceProfile: profile,
        activeTypes,
        levels,
    }
}

function addIntervalDate(value, interval) {
    const dateText = String(value || '').slice(0, 10)
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateText)) return null
    const date = new Date(`${dateText}T12:00:00Z`)
    if (!Number.isFinite(date.getTime())) return null
    if (interval.unit === 'months') date.setUTCMonth(date.getUTCMonth() + interval.value)
    else date.setUTCDate(date.getUTCDate() + interval.value)
    return date.toISOString().slice(0, 10)
}

function sameValue(left, right, key = '') {
    if (left == null && right == null) return true
    if (key.toLowerCase().endsWith('date')) return String(left || '').slice(0, 10) === String(right || '').slice(0, 10)
    if (typeof left === 'number' || typeof right === 'number') return Number(left) === Number(right)
    return String(left) === String(right)
}

function changedPayload(current, target) {
    return Object.fromEntries(Object.entries(target).filter(([key, value]) => !sameValue(current[key], value, key)))
}

function csvValue(value) {
    const text = value == null ? '' : String(value)
    return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

function reconciliationCsv(rows) {
    const headers = [
        'Equipment ID', 'Fleet', 'Make', 'Model', 'Workbook row', 'Workbook classification', 'Profile',
        'Equipment changes', 'Service plan changes', 'Result',
    ]
    return [headers.join(','), ...rows.map((row) => [
        row.equipmentId, row.fleet, row.make, row.model, row.excelRow, row.classification, row.profile,
        row.equipmentChanges, row.planChanges, row.result,
    ].map(csvValue).join(','))].join('\r\n') + '\r\n'
}

function stablePlanFingerprint(plan) {
    return createHash('sha256').update(JSON.stringify({
        policy: plan.policy,
        sourceHash: plan.sourceHash,
        exceptions: plan.exceptions,
        equipmentUpdates: plan.equipmentUpdates,
        planUpdates: plan.planUpdates,
        planCreates: plan.planCreates,
        planDeletes: plan.planDeletes,
    })).digest('hex')
}

function buildBatchBody(operations) {
    const batchBoundary = `batch_${randomUUID().replaceAll('-', '')}`
    const changeBoundary = `changeset_${randomUUID().replaceAll('-', '')}`
    const lines = [
        `--${batchBoundary}`,
        `Content-Type: multipart/mixed; boundary=${changeBoundary}`,
        '',
    ]
    operations.forEach((operation, index) => {
        lines.push(`--${changeBoundary}`)
        lines.push('Content-Type: application/http')
        lines.push('Content-Transfer-Encoding: binary')
        lines.push(`Content-ID: ${index + 1}`)
        lines.push('')
        lines.push(`${operation.method} ${operation.url} HTTP/1.1`)
        lines.push('Accept: application/json')
        if (operation.etag) lines.push(`If-Match: ${operation.etag}`)
        lines.push('')
        if (operation.method !== 'DELETE') {
            lines.splice(lines.length - 1, 0, 'Content-Type: application/json; type=entry')
            lines.push(JSON.stringify(operation.payload))
        }
    })
    lines.push(`--${changeBoundary}--`)
    lines.push(`--${batchBoundary}--`)
    lines.push('')
    return { body: lines.join('\r\n'), contentType: `multipart/mixed; boundary=${batchBoundary}` }
}

async function applyBatch(origin, token, operations, batchNumber, batchCount) {
    const request = buildBatchBody(operations)
    const response = await fetch(`${origin}/api/data/v9.2/$batch`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': request.contentType },
        body: request.body,
    })
    const text = await response.text()
    if (!response.ok || /HTTP\/1\.1\s+[45]\d\d/.test(text)) {
        fail(`Dataverse configuration batch ${batchNumber}/${batchCount} failed. The current changeset was rolled back; use the backup to inspect earlier batches.`)
    }
    process.stdout.write(`Applied batch ${batchNumber}/${batchCount} (${operations.length} operations).\n`)
}

async function readLive(origin, token) {
    const equipment = await fetchAll(origin, token, 'gr_equipments', {
        '$select': 'gr_equipmentid,gr_fleet,gr_make,gr_model,gr_powertype,gr_serviceprogramme,gr_maintenanceprofile,gr_customaenabled,gr_custombenabled,gr_customcenabled,gr_customaintervaldays,gr_custombintervaldays,gr_customcintervaldays,statecode',
        '$filter': 'statecode eq 0',
        '$orderby': 'gr_make asc,gr_model asc,gr_fleet asc',
    })
    const servicePlans = await fetchAll(origin, token, 'gr_equipmentserviceplans', {
        '$select': 'gr_equipmentserviceplanid,gr_servicetype,gr_intervalhours,gr_lastcompleteddate,gr_lastcompletedhours,gr_nextduehours,gr_nextduedate,gr_active,_gr_equipment_value,_gr_lastcompletedjob_value',
    })
    return { equipment, servicePlans }
}

function createPlan(source, live) {
    const electricIntervalsOnly = scope === 'electric-standard-intervals'
    const classifications = source.classifications || []
    const classificationsByKey = new Map()
    const exceptions = []
    for (const row of electricIntervalsOnly ? [] : classifications) {
        const key = equipmentKey(sourceText(row.make, '(Make not recorded)'), sourceText(row.model, '(Model not recorded)'))
        if (classificationsByKey.has(key)) exceptions.push({ type: 'duplicate-workbook-group', excelRow: row.excelRow, make: row.make, model: row.model })
        else classificationsByKey.set(key, row)
    }

    const equipmentByKey = new Map()
    for (const equipment of live.equipment) {
        const key = equipmentKey(equipment.gr_make, equipment.gr_model)
        const rows = equipmentByKey.get(key) || []
        rows.push(equipment)
        equipmentByKey.set(key, rows)
    }
    for (const [key, classification] of electricIntervalsOnly ? [] : classificationsByKey) {
        const actual = equipmentByKey.get(key)?.length || 0
        if (actual !== classification.activeEquipment) {
            exceptions.push({
                type: 'live-count-mismatch', excelRow: classification.excelRow, make: classification.make,
                model: classification.model, workbookCount: classification.activeEquipment, liveCount: actual,
            })
        }
    }

    const plansByEquipment = new Map()
    for (const servicePlan of live.servicePlans) {
        const equipmentId = String(servicePlan._gr_equipment_value || '').toLowerCase()
        if (!equipmentId) continue
        const rows = plansByEquipment.get(equipmentId) || []
        rows.push(servicePlan)
        plansByEquipment.set(equipmentId, rows)
    }

    const equipmentUpdates = []
    const planUpdates = []
    const planCreates = []
    const planDeletes = []
    const reconciliation = []
    let matchedEquipment = 0

    for (const equipment of live.equipment) {
        const classification = electricIntervalsOnly
            ? equipment.gr_powertype === POWER_TYPES.ELECTRIC
                && equipment.gr_serviceprogramme === SERVICE_PROGRAMMES.ELECTRIC_STANDARD
                ? { powerType: 'Electric', excelRow: '' }
                : null
            : classificationsByKey.get(equipmentKey(equipment.gr_make, equipment.gr_model))
        if (!classification) continue
        matchedEquipment += 1
        const equipmentId = String(equipment.gr_equipmentid).toLowerCase()
        const configuration = configurationFor(classification, equipment)
        if (configuration.maintenanceProfile === MAINTENANCE_PROFILES.CUSTOM) {
            for (const serviceType of configuration.activeTypes) {
                if (configuration.levels[serviceType].interval.value <= 0) {
                    exceptions.push({ type: 'invalid-custom-profile-interval', equipmentId, fleet: equipment.gr_fleet || '', serviceType })
                }
            }
        }
        const equipmentPayload = electricIntervalsOnly ? {} : changedPayload(equipment, {
            gr_powertype: configuration.powerType,
            gr_serviceprogramme: configuration.serviceProgramme,
            gr_maintenanceprofile: configuration.maintenanceProfile,
        })
        if (Object.keys(equipmentPayload).length) {
            equipmentUpdates.push({
                equipmentId, fleet: equipment.gr_fleet || '', etag: equipment['@odata.etag'],
                current: {
                    gr_powertype: equipment.gr_powertype ?? null,
                    gr_serviceprogramme: equipment.gr_serviceprogramme ?? null,
                    gr_maintenanceprofile: equipment.gr_maintenanceprofile ?? null,
                },
                payload: equipmentPayload,
            })
        }

        const equipmentPlans = plansByEquipment.get(equipmentId) || []
        const byType = new Map()
        for (const servicePlan of equipmentPlans) {
            const rows = byType.get(servicePlan.gr_servicetype) || []
            rows.push(servicePlan)
            byType.set(servicePlan.gr_servicetype, rows)
        }
        for (const [serviceType, rows] of byType) {
            if (rows.length > 1 && [SERVICE_TYPES.A, SERVICE_TYPES.B, SERVICE_TYPES.C].includes(serviceType)) {
                const ranked = [...rows].sort((left, right) => {
                    const score = (row) => (row.gr_lastcompleteddate ? 100 : 0)
                        + (row.gr_lastcompletedhours != null ? 50 : 0)
                        + (row.gr_nextduehours != null || row.gr_nextduedate ? 10 : 0)
                        + (row.gr_active ? 1 : 0)
                    return score(right) - score(left)
                        || String(left.gr_equipmentserviceplanid).localeCompare(String(right.gr_equipmentserviceplanid))
                })
                const [canonical, ...duplicates] = ranked
                byType.set(serviceType, [canonical])
                planDeletes.push(...duplicates.map((row) => ({
                    planId: row.gr_equipmentserviceplanid,
                    equipmentId,
                    fleet: equipment.gr_fleet || '',
                    serviceType,
                    etag: row['@odata.etag'],
                    current: row,
                    retainedPlanId: canonical.gr_equipmentserviceplanid,
                })))
            }
        }

        const duplicateDeletes = planDeletes.filter((item) => item.equipmentId === equipmentId).length
        const equipmentPlanActions = duplicateDeletes ? [`remove ${duplicateDeletes} duplicate plan${duplicateDeletes === 1 ? '' : 's'}`] : []
        for (const serviceType of [SERVICE_TYPES.A, SERVICE_TYPES.B, SERVICE_TYPES.C]) {
            const rows = byType.get(serviceType) || []
            if (rows.length > 1) continue
            const existing = rows[0]
            const level = configuration.levels[serviceType]
            if (!level) {
                if (existing && existing.gr_active !== false) {
                    planUpdates.push({
                        planId: existing.gr_equipmentserviceplanid, equipmentId, serviceType,
                        etag: existing['@odata.etag'], current: existing, payload: { gr_active: false },
                    })
                    equipmentPlanActions.push(`${serviceType}: deactivate`)
                }
                continue
            }
            if (!existing) {
                planCreates.push({
                    equipmentId, serviceType,
                    payload: {
                        gr_servicetype: serviceType,
                        gr_intervalhours: level.hours,
                        gr_active: true,
                        'gr_Equipment@odata.bind': `/gr_equipments(${equipmentId})`,
                    },
                })
                equipmentPlanActions.push(`${serviceType}: create ${level.hours}h`)
                continue
            }
            const nextDueHours = existing.gr_lastcompletedhours != null
                ? Number(existing.gr_lastcompletedhours) + level.hours
                : existing.gr_nextduehours != null && existing.gr_intervalhours != null
                    ? Number(existing.gr_nextduehours) - Number(existing.gr_intervalhours) + level.hours
                    : existing.gr_nextduehours ?? null
            const nextDueDate = existing.gr_lastcompleteddate
                ? addIntervalDate(existing.gr_lastcompleteddate, level.interval)
                : existing.gr_nextduedate ? String(existing.gr_nextduedate).slice(0, 10) : null
            const payload = changedPayload(existing, {
                gr_active: true,
                gr_intervalhours: level.hours,
                gr_nextduehours: nextDueHours,
                gr_nextduedate: nextDueDate,
            })
            if (Object.keys(payload).length) {
                planUpdates.push({
                    planId: existing.gr_equipmentserviceplanid, equipmentId, serviceType,
                    etag: existing['@odata.etag'], current: existing, payload,
                })
                equipmentPlanActions.push(`${serviceType}: update ${Object.keys(payload).join('/')}`)
            }
        }

        reconciliation.push({
            equipmentId,
            fleet: equipment.gr_fleet || '',
            make: equipment.gr_make || '',
            model: equipment.gr_model || '',
            excelRow: classification.excelRow,
            classification: classification.powerType,
            profile: profileLabel(configuration.maintenanceProfile),
            equipmentChanges: Object.keys(equipmentPayload).join(', ') || 'None',
            planChanges: equipmentPlanActions.join('; ') || 'None',
            result: equipmentPlanActions.length || Object.keys(equipmentPayload).length ? 'Planned change' : 'Already configured',
        })
    }

    const sourceHash = createHash('sha256').update(electricIntervalsOnly
        ? 'electric-standard|a=500h/6m|c=3000h/36m|profile-calendar-multiplier|2026-12-02'
        : JSON.stringify(source)).digest('hex')
    const policy = electricIntervalsOnly
        ? 'explicit-electric-standard-only|active-equipment-only|preserve-profile-and-history|reconcile-ac-plans|etag-bound'
        : 'reviewed-exact-make-model|active-equipment-only|snapshot-count-checked|preserve-valid-profile|default-missing-profile-standard|reconcile-abc-plans|etag-bound'
    const plan = {
        mode,
        scope,
        policy,
        sourceWorkbook: electricIntervalsOnly ? '' : source.summary?.workbookPath || '',
        sourceHash,
        liveActiveEquipment: live.equipment.length,
        workbookClassifiedGroups: electricIntervalsOnly ? 0 : classifications.length,
        workbookClassifiedEquipment: electricIntervalsOnly ? 0 : classifications.reduce((sum, row) => sum + Number(row.activeEquipment || 0), 0),
        matchedEquipment,
        unclassifiedLiveEquipment: live.equipment.length - matchedEquipment,
        existingServicePlans: live.servicePlans.length,
        equipmentUpdates,
        planUpdates,
        planCreates,
        planDeletes,
        exceptions,
        reconciliation,
    }
    plan.planFingerprint = stablePlanFingerprint(plan)
    return plan
}

async function writeReports(plan, applied = null) {
    await mkdir(reportDirectory, { recursive: true })
    const reportStem = scope === 'electric-standard-intervals'
        ? 'electric-standard-maintenance-intervals'
        : 'equipment-maintenance-configuration'
    const planPath = path.join(reportDirectory, `${reportStem}-plan-${REPORT_DATE}.json`)
    const reconciliationPath = path.join(reportDirectory, `${reportStem}-reconciliation-${REPORT_DATE}.csv`)
    const summary = {
        mode,
        scope,
        policy: plan.policy,
        sourceWorkbook: plan.sourceWorkbook,
        liveActiveEquipment: plan.liveActiveEquipment,
        workbookClassifiedGroups: plan.workbookClassifiedGroups,
        workbookClassifiedEquipment: plan.workbookClassifiedEquipment,
        matchedEquipment: plan.matchedEquipment,
        unclassifiedLiveEquipment: plan.unclassifiedLiveEquipment,
        existingServicePlans: plan.existingServicePlans,
        equipmentUpdates: plan.equipmentUpdates.length,
        servicePlanUpdates: plan.planUpdates.length,
        servicePlanCreates: plan.planCreates.length,
        duplicateServicePlanDeletes: plan.planDeletes.length,
        exceptions: plan.exceptions,
        planFingerprint: plan.planFingerprint,
        mutationsPerformed: Boolean(applied),
        applied,
    }
    await writeFile(planPath, `${JSON.stringify({ ...summary, operations: {
        equipmentUpdates: plan.equipmentUpdates,
        planUpdates: plan.planUpdates,
        planCreates: plan.planCreates,
        planDeletes: plan.planDeletes,
    } }, null, 2)}\n`)
    await writeFile(reconciliationPath, reconciliationCsv(plan.reconciliation))
    return { summary, planPath, reconciliationPath }
}

async function verifyApplied(origin, token, source) {
    const live = await readLive(origin, token)
    const plan = createPlan(source, live)
    return {
        remainingEquipmentUpdates: plan.equipmentUpdates.length,
        remainingServicePlanUpdates: plan.planUpdates.length,
        remainingServicePlanCreates: plan.planCreates.length,
        remainingServicePlanDeletes: plan.planDeletes.length,
        exceptions: plan.exceptions,
        matchedEquipment: plan.matchedEquipment,
    }
}

await loadEnvironment()
const configuredDataverseUrl = String(process.env.DATAVERSE_URL || process.env.VITE_DATAVERSE_URL || '').trim()
if (!configuredDataverseUrl) fail('DATAVERSE_URL or VITE_DATAVERSE_URL is not configured.')
const origin = new URL(configuredDataverseUrl).origin
const token = acquireDelegatedDataverseToken(origin)
const source = scope === 'electric-standard-intervals'
    ? {}
    : JSON.parse(await readFile(sourcePath, 'utf8'))
const live = await readLive(origin, token)
const plan = createPlan(source, live)
const report = await writeReports(plan)

if (mode === 'plan') {
    process.stdout.write(`${JSON.stringify({ ...report.summary, planPath: report.planPath, reconciliationPath: report.reconciliationPath }, null, 2)}\n`)
    process.exit(0)
}

if (argumentsByName.get('confirm-production-configuration') !== true) fail('Apply requires --confirm-production-configuration.')
if (approvedFingerprint !== plan.planFingerprint) fail('Apply requires the exact current --confirm-plan fingerprint.')
if (plan.exceptions.length) fail(`Apply refused because ${plan.exceptions.length} reconciliation exception(s) remain.`)
const backupPath = path.resolve(String(argumentsByName.get('backup') || ''))
if (!argumentsByName.get('backup') || existsSync(backupPath)) fail('Apply requires a new backup path.')
await writeFile(backupPath, `${JSON.stringify({
    capturedUtc: new Date().toISOString(),
    dataverseOrigin: origin,
    sourceWorkbook: plan.sourceWorkbook,
    planFingerprint: plan.planFingerprint,
    equipmentUpdates: plan.equipmentUpdates,
    planUpdates: plan.planUpdates,
    planCreates: plan.planCreates,
    planDeletes: plan.planDeletes,
}, null, 2)}\n`, { flag: 'wx' })

const operations = [
    ...plan.equipmentUpdates.map((item) => ({
        method: 'PATCH', url: `/api/data/v9.2/gr_equipments(${item.equipmentId})`, etag: item.etag, payload: item.payload,
    })),
    ...plan.planUpdates.map((item) => ({
        method: 'PATCH', url: `/api/data/v9.2/gr_equipmentserviceplans(${item.planId})`, etag: item.etag, payload: item.payload,
    })),
    ...plan.planCreates.map((item) => ({
        method: 'POST', url: '/api/data/v9.2/gr_equipmentserviceplans', payload: item.payload,
    })),
    ...plan.planDeletes.map((item) => ({
        method: 'DELETE', url: `/api/data/v9.2/gr_equipmentserviceplans(${item.planId})`, etag: item.etag,
    })),
]
const chunks = []
for (let index = 0; index < operations.length; index += 250) chunks.push(operations.slice(index, index + 250))
for (let index = 0; index < chunks.length; index += 1) await applyBatch(origin, token, chunks[index], index + 1, chunks.length)

const verification = await verifyApplied(origin, token, source)
if (verification.remainingEquipmentUpdates || verification.remainingServicePlanUpdates || verification.remainingServicePlanCreates
    || verification.remainingServicePlanDeletes || verification.exceptions.length) {
    fail(`Configuration writes completed, but verification found remaining work. Use ${backupPath} before any repair.`)
}
const applied = {
    equipmentUpdates: plan.equipmentUpdates.length,
    servicePlanUpdates: plan.planUpdates.length,
    servicePlanCreates: plan.planCreates.length,
    duplicateServicePlanDeletes: plan.planDeletes.length,
    operations: operations.length,
    verifiedEquipment: verification.matchedEquipment,
    backupPath,
}
const appliedReport = await writeReports(plan, applied)
process.stdout.write(`${JSON.stringify({ ...appliedReport.summary, planPath: appliedReport.planPath, reconciliationPath: appliedReport.reconciliationPath }, null, 2)}\n`)
