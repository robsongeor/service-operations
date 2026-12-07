import { fetchEquipment, invalidateEquipmentCache, subscribeToEquipmentData } from '../../jobs/services/equipmentApi'
import type { Equipment } from '../../jobs/types/equipment.types'
import { normalizeEquipmentInput, type EquipmentUpdateInput } from '../types/equipmentManager.types'
import { MAINTENANCE_PROFILES, type EquipmentMaintenanceSetupInput, type MaintenanceProfile } from '../servicePlans/maintenanceConfiguration'
import {
    EquipmentDeleteBlockedError,
    equipmentDependencyEntityLabel,
    mergeEquipmentDeleteDependencies,
    parseEquipmentDeleteDependencies,
    readableEquipmentDeleteFailure,
    type EquipmentDeleteDependency,
} from './equipmentDeleteFailure'

const API_URL = `${import.meta.env.VITE_DATAVERSE_URL}/api/data/v9.2`

export { fetchEquipment, subscribeToEquipmentData }

export { equipmentDeleteDependenciesFrom } from './equipmentDeleteFailure'

type DeleteDependencyQuery = {
    entityLogicalName: string
    entitySetName: string
    idField: string
    select: string[]
    label: (row: Record<string, unknown>) => string | undefined
}

const deleteDependencyQueries: DeleteDependencyQuery[] = [
    { entityLogicalName: 'gr_chargeableinvoicereview', entitySetName: 'gr_chargeableinvoicereviews', idField: 'gr_chargeableinvoicereviewid', select: ['gr_invoicenumber'], label: (row) => row.gr_invoicenumber ? `Invoice ${row.gr_invoicenumber}` : undefined },
    { entityLogicalName: 'gr_christchurchjobbookentry', entitySetName: 'gr_christchurchjobbookentries', idField: 'gr_christchurchjobbookentryid', select: ['gr_jobnumber'], label: (row) => row.gr_jobnumber ? `Job ${row.gr_jobnumber}` : undefined },
    { entityLogicalName: 'gr_equipmentserviceplan', entitySetName: 'gr_equipmentserviceplans', idField: 'gr_equipmentserviceplanid', select: ['gr_servicetype'], label: (row) => typeof row['gr_servicetype@OData.Community.Display.V1.FormattedValue'] === 'string' ? `${row['gr_servicetype@OData.Community.Display.V1.FormattedValue']} Service` : undefined },
    { entityLogicalName: 'gr_hastingsjobbookentry', entitySetName: 'gr_hastingsjobbookentries', idField: 'gr_hastingsjobbookentryid', select: ['gr_jobnumber'], label: (row) => row.gr_jobnumber ? `Job ${row.gr_jobnumber}` : undefined },
    { entityLogicalName: 'gr_job', entitySetName: 'gr_jobs', idField: 'gr_jobid', select: ['gr_jobnumber', 'gr_description'], label: (row) => row.gr_jobnumber ? `Job ${row.gr_jobnumber}` : typeof row.gr_description === 'string' ? row.gr_description : undefined },
    { entityLogicalName: 'gr_jobbookentry', entitySetName: 'gr_jobbookentries', idField: 'gr_jobbookentryid', select: ['gr_jobnumber'], label: (row) => row.gr_jobnumber ? `Job ${row.gr_jobnumber}` : undefined },
    { entityLogicalName: 'gr_quote', entitySetName: 'gr_quotes', idField: 'gr_quoteid', select: ['gr_quotenumber', 'gr_name'], label: (row) => row.gr_quotenumber ? `Quote ${row.gr_quotenumber}` : typeof row.gr_name === 'string' ? row.gr_name : undefined },
    { entityLogicalName: 'gr_sitecheckequipmentexclusion', entitySetName: 'gr_sitecheckequipmentexclusions', idField: 'gr_sitecheckequipmentexclusionid', select: ['gr_name'], label: (row) => typeof row.gr_name === 'string' ? row.gr_name : undefined },
    { entityLogicalName: 'gr_sitecheckscheduleequipment', entitySetName: 'gr_sitecheckscheduleequipments', idField: 'gr_sitecheckscheduleequipmentid', select: ['gr_name'], label: (row) => typeof row.gr_name === 'string' ? row.gr_name : undefined },
    { entityLogicalName: 'gr_waikatojobbookentry', entitySetName: 'gr_waikatojobbookentries', idField: 'gr_waikatojobbookentryid', select: ['gr_jobnumber'], label: (row) => row.gr_jobnumber ? `Job ${row.gr_jobnumber}` : undefined },
    { entityLogicalName: 'gr_wofinspection', entitySetName: 'gr_wofinspections', idField: 'gr_wofinspectionid', select: ['gr_name'], label: (row) => typeof row.gr_name === 'string' ? row.gr_name : undefined },
]

async function fetchEquipmentDeleteDependencies(token: string, equipmentId: string) {
    const responses = await Promise.all(deleteDependencyQueries.map(async (query): Promise<EquipmentDeleteDependency[]> => {
        const select = [query.idField, ...query.select, '_gr_equipment_value'].join(',')
        const response = await fetch(`${API_URL}/${query.entitySetName}?$select=${select}&$filter=_gr_equipment_value eq ${equipmentId}`, {
            headers: {
                Authorization: `Bearer ${token}`,
                Accept: 'application/json',
                Prefer: 'odata.include-annotations="OData.Community.Display.V1.FormattedValue"',
            },
        })
        if (!response.ok) return []
        const data = await response.json() as { value?: Record<string, unknown>[] }
        return (data.value ?? []).flatMap((row) => {
            const recordId = row[query.idField]
            if (typeof recordId !== 'string') return []
            return [{
                entityLogicalName: query.entityLogicalName,
                entityLabel: equipmentDependencyEntityLabel(query.entityLogicalName),
                recordId,
                recordLabel: query.label(row),
            }]
        })
    }))
    return responses.flat()
}

function equipmentPayload(input: EquipmentUpdateInput) {
    const normalized = normalizeEquipmentInput(input)
    return {
        gr_fleet: normalized.fleet || null,
        gr_alternatefleetnumbers: normalized.alternateFleetNumbers || null,
        gr_make: normalized.make || null,
        gr_model: normalized.model || null,
        gr_serial: normalized.serial || null,
        gr_registrationnumber: normalized.registrationNumber || null,
        gr_compliancestatus: normalized.complianceStatus,
        gr_wofrequired: normalized.wofRequired,
        gr_currentwofexpiry: normalized.currentWofExpiry || null,
        gr_regoexpiry: normalized.regoExpiry || null,
        gr_powertype: normalized.powerType,
        gr_serviceprogramme: normalized.serviceProgramme,
        gr_maintenanceprofile: normalized.maintenanceProfile,
        gr_servicingstatus: normalized.servicingStatus,
        gr_ownershiptype: normalized.ownershipType,
        gr_sitecheckavailability: normalized.siteCheckAvailability,
        gr_customaenabled: normalized.customAEnabled,
        gr_custombenabled: normalized.customBEnabled,
        gr_customcenabled: normalized.customCEnabled,
        gr_customaintervaldays: normalized.customAIntervalDays ? Number(normalized.customAIntervalDays) : null,
        gr_custombintervaldays: normalized.customBIntervalDays ? Number(normalized.customBIntervalDays) : null,
        gr_customcintervaldays: normalized.customCIntervalDays ? Number(normalized.customCIntervalDays) : null,
        'gr_Site@odata.bind': normalized.siteId ? `/gr_sites(${normalized.siteId})` : null,
    }
}

export async function createEquipment(
    token: string,
    input: EquipmentUpdateInput,
): Promise<Equipment> {
    const response = await fetch(`${API_URL}/gr_equipments`, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
            Prefer: 'return=representation',
        },
        body: JSON.stringify(equipmentPayload(input)),
    })
    if (!response.ok) {
        const detail = await response.text()
        throw new Error(`Failed to create equipment: ${detail || `${response.status} ${response.statusText}`}`)
    }
    const data = await response.json()
    invalidateEquipmentCache(token)
    return data
}

export async function updateEquipment(
    token: string,
    equipmentId: string,
    input: EquipmentUpdateInput,
): Promise<void> {
    const response = await fetch(`${API_URL}/gr_equipments(${equipmentId})`, {
        method: 'PATCH',
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify(equipmentPayload(input)),
    })

    if (!response.ok) {
        const detail = await response.text()
        throw new Error(`Failed to update equipment: ${detail || `${response.status} ${response.statusText}`}`)
    }
    invalidateEquipmentCache(token)
}

export async function updateEquipmentMaintenanceProfile(
    token: string,
    equipmentId: string,
    maintenanceProfile: MaintenanceProfile,
    options: { etag?: string; invalidate?: boolean } = {},
): Promise<void> {
    if (!Object.values(MAINTENANCE_PROFILES).includes(maintenanceProfile)) throw new Error('Select a valid maintenance profile.')
    const response = await fetch(`${API_URL}/gr_equipments(${equipmentId})`, {
        method: 'PATCH',
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
            ...(options.etag ? { 'If-Match': options.etag } : {}),
        },
        body: JSON.stringify({ gr_maintenanceprofile: maintenanceProfile }),
    })
    if (response.status === 412) throw new Error('Someone else changed this Equipment. Refresh the Customer before retrying.')
    if (!response.ok) {
        const detail = await response.text()
        throw new Error(`Failed to update Equipment maintenance profile: ${detail || `${response.status} ${response.statusText}`}`)
    }
    if (options.invalidate !== false) invalidateEquipmentCache(token)
}

export async function updateEquipmentMaintenanceSetup(
    token: string,
    equipmentId: string,
    input: EquipmentMaintenanceSetupInput,
): Promise<void> {
    const response = await fetch(`${API_URL}/gr_equipments(${equipmentId})`, {
        method: 'PATCH',
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
        },
        body: JSON.stringify({
            gr_powertype: input.powerType,
            gr_serviceprogramme: input.serviceProgramme,
            gr_maintenanceprofile: input.maintenanceProfile,
            gr_customaenabled: input.customAEnabled,
            gr_custombenabled: input.customBEnabled,
            gr_customcenabled: input.customCEnabled,
            gr_customaintervaldays: input.customAIntervalDays,
            gr_custombintervaldays: input.customBIntervalDays,
            gr_customcintervaldays: input.customCIntervalDays,
        }),
    })
    if (!response.ok) {
        const detail = await response.text()
        throw new Error(`Failed to save Equipment maintenance setup: ${detail || `${response.status} ${response.statusText}`}`)
    }
    invalidateEquipmentCache(token)
}

export async function deleteEquipment(token: string, equipmentId: string): Promise<void> {
    const response = await fetch(`${API_URL}/gr_equipments(${equipmentId})`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    })
    if (!response.ok) {
        const detail = await response.text()
        const parsed = parseEquipmentDeleteDependencies(detail)
        const discovered = await fetchEquipmentDeleteDependencies(token, equipmentId).catch(() => [])
        const dependencies = mergeEquipmentDeleteDependencies(parsed, discovered)
        if (dependencies.length) throw new EquipmentDeleteBlockedError(dependencies)
        throw new Error(readableEquipmentDeleteFailure(detail, `Equipment could not be deleted (${response.status} ${response.statusText}).`))
    }
    invalidateEquipmentCache(token)
}

export function applyEquipmentUpdate(
    equipment: Equipment,
    input: EquipmentUpdateInput,
    site: Equipment['gr_Site'],
): Equipment {
    const normalized = normalizeEquipmentInput(input)
    return {
        ...equipment,
        gr_fleet: normalized.fleet || null,
        gr_alternatefleetnumbers: normalized.alternateFleetNumbers || null,
        gr_make: normalized.make || null,
        gr_model: normalized.model || null,
        gr_serial: normalized.serial || null,
        gr_registrationnumber: normalized.registrationNumber || null,
        gr_compliancestatus: normalized.complianceStatus,
        gr_wofrequired: normalized.wofRequired,
        gr_currentwofexpiry: normalized.currentWofExpiry || null,
        gr_regoexpiry: normalized.regoExpiry || null,
        gr_powertype: normalized.powerType,
        gr_serviceprogramme: normalized.serviceProgramme,
        gr_maintenanceprofile: normalized.maintenanceProfile,
        gr_servicingstatus: normalized.servicingStatus,
        gr_ownershiptype: normalized.ownershipType,
        gr_sitecheckavailability: normalized.siteCheckAvailability,
        gr_customaenabled: normalized.customAEnabled,
        gr_custombenabled: normalized.customBEnabled,
        gr_customcenabled: normalized.customCEnabled,
        gr_customaintervaldays: normalized.customAIntervalDays ? Number(normalized.customAIntervalDays) : null,
        gr_custombintervaldays: normalized.customBIntervalDays ? Number(normalized.customBIntervalDays) : null,
        gr_customcintervaldays: normalized.customCIntervalDays ? Number(normalized.customCIntervalDays) : null,
        gr_Site: site,
    }
}
