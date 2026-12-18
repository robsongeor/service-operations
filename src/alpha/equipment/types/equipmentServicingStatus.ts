export const EQUIPMENT_SERVICING_STATUSES = {
    NOT_CONFIGURED: 122830000,
    ACTIVE: 122830001,
    NOT_ACTIVE: 122830002,
} as const

export type EquipmentServicingStatus = typeof EQUIPMENT_SERVICING_STATUSES[keyof typeof EQUIPMENT_SERVICING_STATUSES]

export const EQUIPMENT_SERVICING_STATUS_OPTIONS: Array<{ value: EquipmentServicingStatus; label: string }> = [
    { value: EQUIPMENT_SERVICING_STATUSES.NOT_CONFIGURED, label: 'Not configured' },
    { value: EQUIPMENT_SERVICING_STATUSES.ACTIVE, label: 'Active servicing' },
    { value: EQUIPMENT_SERVICING_STATUSES.NOT_ACTIVE, label: 'Not active' },
]

export function isEquipmentServicingStatus(value: unknown): value is EquipmentServicingStatus {
    return Object.values(EQUIPMENT_SERVICING_STATUSES).includes(value as EquipmentServicingStatus)
}

export function resolveEquipmentServicingStatus(value: unknown): EquipmentServicingStatus {
    return isEquipmentServicingStatus(value) ? value : EQUIPMENT_SERVICING_STATUSES.NOT_CONFIGURED
}
