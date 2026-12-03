import { fetchEquipment, invalidateEquipmentCache, subscribeToEquipmentData } from '../../jobs/services/equipmentApi'
import type { Equipment } from '../../jobs/types/equipment.types'
import { normalizeEquipmentInput, type EquipmentUpdateInput } from '../types/equipmentManager.types'
import { MAINTENANCE_PROFILES, type EquipmentMaintenanceSetupInput, type MaintenanceProfile } from '../servicePlans/maintenanceConfiguration'

const API_URL = `${import.meta.env.VITE_DATAVERSE_URL}/api/data/v9.2`

export { fetchEquipment, subscribeToEquipmentData }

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
        throw new Error(`Failed to delete equipment: ${detail || `${response.status} ${response.statusText}`}`)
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
