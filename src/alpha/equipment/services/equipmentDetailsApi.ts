import type { Equipment } from '../../jobs/types/equipment.types'
import type { EquipmentUpdateInput } from '../types/equipmentManager.types'
import { fetchEquipmentById, invalidateEquipmentCache } from '../../jobs/services/equipmentApi'
import { isEquipmentServicingStatus, resolveEquipmentServicingStatus, type EquipmentServicingStatus } from '../types/equipmentServicingStatus'

// Deliberately excludes maintenance configuration, ownership, state and historical readings.
// Servicing participation is a separate operational classification available to approved office roles.
export function equipmentDetailsPatch(input: EquipmentUpdateInput) {
    const id = input.siteId.trim()
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id)) throw new Error('Select a saved Site before moving Equipment.')
    return {
        gr_fleet: input.fleet.trim() || null,
        gr_alternatefleetnumbers: input.alternateFleetNumbers?.trim() || null,
        gr_make: input.make.trim() || null,
        gr_model: input.model.trim() || null,
        gr_serial: input.serial.trim() || null,
        gr_registrationnumber: input.registrationNumber.trim() || null,
        gr_compliancestatus: input.complianceStatus,
        gr_wofrequired: input.wofRequired,
        gr_currentwofexpiry: input.currentWofExpiry.trim() || null,
        gr_regoexpiry: input.regoExpiry.trim() || null,
        gr_servicingstatus: resolveEquipmentServicingStatus(input.servicingStatus),
        'gr_Site@odata.bind': `/gr_sites(${id})`,
    }
}

export async function updateEquipmentDetails(token: string, original: Equipment, input: EquipmentUpdateInput) {
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(original.gr_equipmentid)) throw new Error('Invalid Equipment record.')
    const etag = original['@odata.etag']
    if (!etag || !/^(W\/)?"[^"\r\n]+"$/.test(etag)) throw new Error('Reload Equipment before saving; its version is unavailable.')
    const response = await fetch(`${import.meta.env.VITE_DATAVERSE_URL}/api/data/v9.2/gr_equipments(${original.gr_equipmentid})`, {
        method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'If-Match': etag },
        body: JSON.stringify(equipmentDetailsPatch(input)),
    })
    if (response.status === 412) throw new Error('Someone else changed this Equipment. Close and refresh the register before reopening it; your changes were not saved.')
    if (!response.ok) throw new Error('Equipment details could not be saved. Check your access and reload before retrying.')
    invalidateEquipmentCache()
    let saved: Equipment | undefined
    try {
        saved = await fetchEquipmentById(token, original.gr_equipmentid)
    } catch {
        throw new Error('Equipment was saved, but could not be reloaded. Close and refresh before editing again.')
    }
    if (!saved) throw new Error('Equipment was saved, but could not be reloaded. Close and refresh before editing again.')
    return saved
}

export async function updateEquipmentServicingStatus(
    token: string,
    original: Equipment,
    servicingStatus: EquipmentServicingStatus,
    options: { invalidate?: boolean } = {},
) {
    if (!/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(original.gr_equipmentid)) throw new Error('Invalid Equipment record.')
    if (!isEquipmentServicingStatus(servicingStatus)) throw new Error('Select a valid Servicing Status.')
    const etag = original['@odata.etag']
    if (!etag || !/^(W\/)?"[^"\r\n]+"$/.test(etag)) throw new Error('Reload Equipment before updating servicing; its version is unavailable.')
    const response = await fetch(`${import.meta.env.VITE_DATAVERSE_URL}/api/data/v9.2/gr_equipments(${original.gr_equipmentid})`, {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'If-Match': etag },
        body: JSON.stringify(equipmentServicingStatusPatch(servicingStatus)),
    })
    if (response.status === 412) throw new Error('Someone else changed this Equipment. Refresh the Customer before retrying.')
    if (!response.ok) throw new Error('Servicing Status could not be saved. Check your access and refresh before retrying.')
    if (options.invalidate !== false) invalidateEquipmentCache(token)
}

export function equipmentServicingStatusPatch(servicingStatus: EquipmentServicingStatus) {
    if (!isEquipmentServicingStatus(servicingStatus)) throw new Error('Select a valid Servicing Status.')
    return { gr_servicingstatus: servicingStatus }
}
