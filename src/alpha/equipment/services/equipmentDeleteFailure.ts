export type EquipmentDeleteDependency = {
    entityLogicalName: string
    entityLabel: string
    recordId: string
    recordLabel?: string
}

const ENTITY_LABELS: Record<string, string> = {
    gr_chargeableinvoicereview: 'Chargeable invoice review',
    gr_christchurchjobbookentry: 'Christchurch Job Book entry',
    gr_equipmentserviceplan: 'Equipment service plan',
    gr_hastingsjobbookentry: 'Hastings Job Book entry',
    gr_job: 'Job',
    gr_jobbookentry: 'Auckland Job Book entry',
    gr_quote: 'Quote',
    gr_sitecheckequipmentexclusion: 'Site Check exclusion',
    gr_sitecheckscheduleequipment: 'Site Check schedule selection',
    gr_waikatojobbookentry: 'Waikato Job Book entry',
    gr_wofinspection: 'WOF inspection',
}

export function equipmentDependencyEntityLabel(entityLogicalName: string) {
    return ENTITY_LABELS[entityLogicalName.toLowerCase()]
        ?? entityLogicalName.replace(/^gr_/i, '').replace(/([a-z])([A-Z])/g, '$1 $2')
}

function dataverseMessage(detail: string) {
    try {
        const parsed = JSON.parse(detail) as { error?: { message?: unknown }; message?: unknown }
        const message = parsed.error?.message ?? parsed.message
        return typeof message === 'string' ? message : detail
    } catch {
        return detail
    }
}

export function parseEquipmentDeleteDependencies(detail: string): EquipmentDeleteDependency[] {
    const message = dataverseMessage(detail)
    const dependencies: EquipmentDeleteDependency[] = []
    const pattern = /Restricting entity\s+([\w]+)\s+\(ObjectTypeCode:\s*\d+\)\s+has Id:\s*([\da-f-]{36})/gi
    for (const match of message.matchAll(pattern)) {
        const entityLogicalName = match[1]
        const recordId = match[2].toLowerCase()
        if (dependencies.some((item) => item.entityLogicalName.toLowerCase() === entityLogicalName.toLowerCase() && item.recordId === recordId)) continue
        dependencies.push({
            entityLogicalName,
            entityLabel: equipmentDependencyEntityLabel(entityLogicalName),
            recordId,
        })
    }
    return dependencies
}

export function mergeEquipmentDeleteDependencies(
    ...groups: EquipmentDeleteDependency[][]
): EquipmentDeleteDependency[] {
    const merged = new Map<string, EquipmentDeleteDependency>()
    groups.flat().forEach((dependency) => {
        const key = `${dependency.entityLogicalName.toLowerCase()}:${dependency.recordId.toLowerCase()}`
        const existing = merged.get(key)
        if (!existing || (!existing.recordLabel && dependency.recordLabel)) merged.set(key, dependency)
    })
    return [...merged.values()]
}

export class EquipmentDeleteBlockedError extends Error {
    readonly dependencies: EquipmentDeleteDependency[]

    constructor(dependencies: EquipmentDeleteDependency[]) {
        super(dependencies.length === 1
            ? 'This equipment is still linked to another record and cannot be deleted.'
            : 'This equipment is still linked to other records and cannot be deleted.')
        this.name = 'EquipmentDeleteBlockedError'
        this.dependencies = dependencies
    }
}

export function equipmentDeleteDependenciesFrom(error: unknown) {
    return error instanceof EquipmentDeleteBlockedError ? error.dependencies : []
}

export function readableEquipmentDeleteFailure(detail: string, fallback: string) {
    const message = dataverseMessage(detail).trim()
    if (!message || (message === detail && /^[<{]/.test(message))) return fallback
    if (/associated with another object|cascade restrict|cannot be deleted/i.test(message)) {
        return 'This equipment is still linked to another record and cannot be deleted.'
    }
    return message
}
