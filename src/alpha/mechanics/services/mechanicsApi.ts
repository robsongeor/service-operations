import type { Mechanic } from '../../jobs/types/mechanic.types'
import { fetchAllDataversePages, type DataverseCollectionPage } from '../../shared/dataverse/fetchAllDataversePages.ts'

const API_URL = `${import.meta.env?.VITE_DATAVERSE_URL ?? ''}/api/data/v9.2`

export type MechanicInput = {
    name: string
    surname: string
    greenTreeEmployeeCode: string
    phone: string
    email: string
    camNumber: string
    rego: string
    region: string
    department: number
    jobAssignmentEnabled: boolean
    customerEmailCcEnabled: boolean
}

function headers(token: string, includeContentType = false) {
    return {
        Authorization: `Bearer ${token}`,
        Accept: 'application/json',
        ...(includeContentType ? { 'Content-Type': 'application/json' } : {}),
    }
}

async function ensureSuccess(response: Response, action: string) {
    if (response.ok) return
    const responseText = await response.text()
    let detail = responseText
    try {
        const parsed = JSON.parse(responseText)
        detail = parsed.error?.message || responseText
    } catch {
        // Dataverse occasionally returns plain text.
    }
    throw new Error(`${action}: ${detail || `${response.status} ${response.statusText}`}`)
}

export async function fetchMechanics(token: string, signal?: AbortSignal): Promise<Mechanic[]> {
    const baseUrl = `${API_URL}/gr_mechanics?`
    const init = { cache: 'no-store' as const, headers: headers(token), signal }
    const projections = [
        'gr_mechanicid,gr_name,gr_surname,gr_greentreeemployeecode,gr_phone,gr_email,gr_camnumber,gr_rego,gr_region,gr_department,gr_jobassignmentenabled,gr_customeremailccenabled,statecode',
        'gr_mechanicid,gr_name,gr_phone,gr_email,gr_camnumber,gr_rego,gr_region,gr_department,gr_jobassignmentenabled,gr_customeremailccenabled,statecode',
        'gr_mechanicid,gr_name,gr_phone,gr_email,gr_camnumber,gr_rego,gr_region,gr_department,gr_jobassignmentenabled,statecode',
        'gr_mechanicid,gr_name,gr_phone,gr_email,gr_camnumber,gr_rego,gr_region,statecode',
    ]
    let response = await fetch(`${baseUrl}$select=${projections[0]}&$orderby=gr_name asc`, init)
    for (let index = 1; response.status === 400 && index < projections.length; index += 1) {
        response = await fetch(`${baseUrl}$select=${projections[index]}&$orderby=gr_name asc`, init)
    }
    await ensureSuccess(response, 'Failed to load staff')
    const firstPage = await response.json() as DataverseCollectionPage<Mechanic>
    const remaining = firstPage['@odata.nextLink']
        ? await fetchAllDataversePages<Mechanic>(
            firstPage['@odata.nextLink'],
            init,
            (nextResponse) => ensureSuccess(nextResponse, 'Failed to load staff'),
        )
        : []
    return [...(firstPage.value ?? []), ...remaining]
}

export async function createMechanic(token: string, mechanic: MechanicInput): Promise<Mechanic> {
    const response = await fetch(`${API_URL}/gr_mechanics`, {
        method: 'POST',
        headers: { ...headers(token, true), Prefer: 'return=representation' },
        body: JSON.stringify({
            gr_name: mechanic.name.trim(),
            gr_surname: mechanic.surname.trim() || null,
            gr_greentreeemployeecode: mechanic.greenTreeEmployeeCode.trim().toUpperCase() || null,
            gr_phone: mechanic.phone.trim() || null,
            gr_email: mechanic.email.trim() || null,
            gr_camnumber: mechanic.camNumber.trim() || null,
            gr_rego: mechanic.rego.trim().replace(/\s+/g, ' ') || null,
            gr_region: mechanic.region.trim() || null,
            gr_department: mechanic.department,
            gr_jobassignmentenabled: mechanic.jobAssignmentEnabled,
            gr_customeremailccenabled: mechanic.customerEmailCcEnabled,
        }),
    })
    await ensureSuccess(response, 'Failed to create staff member')
    return response.json()
}

export async function updateMechanic(
    token: string,
    mechanicId: string,
    mechanic: MechanicInput,
): Promise<void> {
    const response = await fetch(`${API_URL}/gr_mechanics(${mechanicId})`, {
        method: 'PATCH',
        headers: headers(token, true),
        body: JSON.stringify({
            gr_name: mechanic.name.trim(),
            gr_surname: mechanic.surname.trim() || null,
            gr_greentreeemployeecode: mechanic.greenTreeEmployeeCode.trim().toUpperCase() || null,
            gr_phone: mechanic.phone.trim() || null,
            gr_email: mechanic.email.trim() || null,
            gr_camnumber: mechanic.camNumber.trim() || null,
            gr_rego: mechanic.rego.trim().replace(/\s+/g, ' ') || null,
            gr_region: mechanic.region.trim() || null,
            gr_department: mechanic.department,
            gr_jobassignmentenabled: mechanic.jobAssignmentEnabled,
            gr_customeremailccenabled: mechanic.customerEmailCcEnabled,
        }),
    })
    await ensureSuccess(response, 'Failed to update staff member')
}

export async function setMechanicActive(
    token: string,
    mechanicId: string,
    active: boolean,
): Promise<void> {
    const response = await fetch(`${API_URL}/gr_mechanics(${mechanicId})`, {
        method: 'PATCH',
        headers: headers(token, true),
        body: JSON.stringify({ statecode: active ? 0 : 1, statuscode: active ? 1 : 2 }),
    })
    await ensureSuccess(response, `Failed to ${active ? 'activate' : 'deactivate'} staff member`)
}
