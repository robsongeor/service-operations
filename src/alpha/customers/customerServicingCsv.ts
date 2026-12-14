import type { EquipmentServicePlan } from '../equipment/servicePlans/equipmentServicePlan.types.ts'
import { SERVICE_TYPE_OPTIONS } from '../equipment/servicePlans/equipmentServicePlan.types.ts'
import type { ForecastAdjustedServicePlan } from '../equipment/servicePlans/servicePlanStatus.ts'
import { calculateHoursRemaining } from '../equipment/servicePlans/servicePlanStatus.ts'
import type { Equipment } from '../jobs/types/equipment.types.ts'
import { resolveCustomerServicingMeterBasis } from './customerServicingHours.ts'

export type CustomerEquipmentMaintenance = {
    plans: EquipmentServicePlan[]
    primary: ForecastAdjustedServicePlan | null
}

export const CUSTOMER_SERVICING_CSV_COLUMNS = [
    'Fleet Number',
    'Serial Number',
    'Make',
    'Model',
    'Last Known Hour Meter',
    'Hour Meter Recorded Date',
    'Next Service',
    'Next Service Due Hours',
    'Next Service Due Date',
    'Hours Remaining',
] as const

function csvCell(value: unknown) {
    const raw = value == null ? '' : String(value)
    const text = /^[=+\-@]/.test(raw) ? `'${raw}` : raw
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function csvRow(values: readonly unknown[]) {
    return values.map(csvCell).join(',')
}

function serviceTypeLabel(value?: number | null) {
    return SERVICE_TYPE_OPTIONS.find((option) => option.value === value)?.label ?? ''
}

function dateOnly(value?: string | null) {
    const match = value?.match(/^(\d{4})-(\d{2})-(\d{2})/)
    if (!match) return ''
    return `${Number(match[3])}/${match[2]}/${match[1]}`
}

export function customerServicingCsvText(
    equipment: readonly Equipment[],
    maintenanceByEquipment: ReadonlyMap<string, CustomerEquipmentMaintenance>,
) {
    const rows = equipment.map((item) => {
        const maintenance = maintenanceByEquipment.get(item.gr_equipmentid)
        const plans = maintenance?.plans ?? []
        const primary = maintenance?.primary ?? null
        const meterBasis = resolveCustomerServicingMeterBasis(item.gr_currenthourmeter, plans)
        const dueDate = primary?.suggestedService?.date ?? primary?.plan.gr_nextduedate ?? null
        const remaining = primary && meterBasis.effectiveHours != null
            ? calculateHoursRemaining(meterBasis.effectiveHours, primary.plan.gr_nextduehours)
            : null

        return csvRow([
            item.gr_fleet,
            item.gr_serial,
            item.gr_make,
            item.gr_model,
            item.gr_currenthourmeter,
            item.gr_currenthourmeter == null ? '' : dateOnly(item.gr_currenthourmeterrecordeddate),
            serviceTypeLabel(primary?.plan.gr_servicetype),
            primary?.plan.gr_nextduehours,
            dateOnly(dueDate),
            remaining,
        ])
    })

    return `\uFEFF${csvRow(CUSTOMER_SERVICING_CSV_COLUMNS)}\r\n${rows.join('\r\n')}${rows.length ? '\r\n' : ''}`
}

function safeFilenamePart(value: string, fallback: string) {
    const withoutControlCharacters = [...value]
        .filter((character) => character.charCodeAt(0) >= 32)
        .join('')
    return withoutControlCharacters
        .trim()
        .replace(/[<>:"/\\|?*]/g, '-')
        .replace(/\s+/g, ' ')
        .replace(/[. ]+$/g, '') || fallback
}

export function customerServicingCsvFilename(customerName: string, date: string) {
    return `${safeFilenamePart(customerName, 'Customer')} - Servicing - ${date}.csv`
}
