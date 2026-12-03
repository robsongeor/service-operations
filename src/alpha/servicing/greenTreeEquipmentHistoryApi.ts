import type { PlannedServiceType } from '../equipment/servicePlans/equipmentServicePlan.types'

export type GreenTreeSmrStatus = 'exact' | 'missing' | 'ambiguous'

export type GreenTreeEquipmentHistoryJob = {
    jobNumber: string
    name: string
    date: string | null
    story: string
    smr: number | null
    smrStatus: GreenTreeSmrStatus
}

export type GreenTreeEquipmentHistory = {
    equipmentCode: string
    jobs: GreenTreeEquipmentHistoryJob[]
}

export type GreenTreeHourMeterFallback = {
    hours: number
    date: string
    sourceJobNumber: string
}

export type GreenTreeServiceBaselineSelection = {
    requestId: number
    serviceType: PlannedServiceType
    date: string
    hours: number
    sourceJobNumber: string
    usedExactSmr: boolean
}

export type GreenTreeServiceBaselineCandidate = Omit<GreenTreeServiceBaselineSelection, 'requestId'>

export function resolveGreenTreeServiceBaseline(
    job: GreenTreeEquipmentHistoryJob,
    serviceType: PlannedServiceType,
): GreenTreeServiceBaselineCandidate | null {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(job.date ?? '')) return null
    const usedExactSmr = job.smrStatus === 'exact'
        && job.smr != null
        && Number.isFinite(job.smr)
        && job.smr >= 0
    return {
        serviceType,
        date: job.date!,
        hours: usedExactSmr ? job.smr! : 0,
        sourceJobNumber: job.jobNumber,
        usedExactSmr,
    }
}

export function resolveLatestGreenTreeHourMeter(history: GreenTreeEquipmentHistory): GreenTreeHourMeterFallback | null {
    const latest = history.jobs
        .filter((job) => job.smrStatus === 'exact'
            && job.smr != null
            && Number.isFinite(job.smr)
            && job.smr >= 0
            && /^\d{4}-\d{2}-\d{2}$/.test(job.date ?? ''))
        .sort((left, right) => right.date!.localeCompare(left.date!))[0]
    return latest ? { hours: latest.smr!, date: latest.date!, sourceJobNumber: latest.jobNumber } : null
}

export async function fetchGreenTreeEquipmentHistory(accessToken: string, equipmentCode: string, signal?: AbortSignal) {
    const response = await fetch(`/api/greentreeequipmenthistory?equipmentCode=${encodeURIComponent(equipmentCode)}`, {
        method: 'GET',
        signal,
        headers: {
            Accept: 'application/json',
            'X-Dataverse-Authorization': `Bearer ${accessToken}`,
        },
    })
    let body: unknown = null
    try { body = await response.json() } catch { /* safe error below */ }
    if (!response.ok) {
        const message = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
            ? body.error
            : 'The GreenTree Equipment history could not be loaded.'
        throw new Error(message)
    }
    if (!body || typeof body !== 'object' || !Array.isArray((body as GreenTreeEquipmentHistory).jobs)) {
        throw new Error('GreenTree returned an invalid Equipment-history response.')
    }
    return body as GreenTreeEquipmentHistory
}
