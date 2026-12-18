import { fetchEquipmentById, invalidateEquipmentCache } from '../../jobs/services/equipmentApi'
import type { Equipment } from '../../jobs/types/equipment.types'
import type { RegoRenewalInput } from '../types/rego.types'
import { normalizeRegoDateOnly, validateRegoRenewal } from '../utils/regoRules'

const API_URL = `${import.meta.env.VITE_DATAVERSE_URL}/api/data/v9.2`

export async function updateEquipmentRego(token: string, equipment: Equipment, input: RegoRenewalInput): Promise<Equipment> {
    const error = validateRegoRenewal(input, equipment.gr_regoexpiry)
    if (error) throw new Error(error)
    const current = equipment['@odata.etag'] ? equipment : await fetchEquipmentById(token, equipment.gr_equipmentid)
    if (!current?.['@odata.etag']) throw new Error('Reload the Equipment before saving. Its current version is unavailable.')
    const response = await fetch(`${API_URL}/gr_equipments(${equipment.gr_equipmentid})`, {
        method: 'PATCH',
        headers: {
            Authorization: `Bearer ${token}`,
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'If-Match': current['@odata.etag'],
        },
        body: JSON.stringify({
            gr_registrationnumber: input.registrationNumber.trim().replace(/\s+/g, ' ').toUpperCase(),
            gr_regoexpiry: normalizeRegoDateOnly(input.regoExpiry),
        }),
    })
    if (response.status === 412) throw new Error('This Equipment changed after you opened it. Reload the register and review the renewal again.')
    if (!response.ok) throw new Error(`The REGO renewal could not be saved: ${await response.text()}`)
    invalidateEquipmentCache(token)
    const refreshed = await fetchEquipmentById(token, equipment.gr_equipmentid)
    if (!refreshed) throw new Error('The renewal was saved, but the refreshed Equipment record could not be loaded.')
    return refreshed
}
