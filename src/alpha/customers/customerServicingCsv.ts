import type { EquipmentServicePlan } from '../equipment/servicePlans/equipmentServicePlan.types.ts'
import { SERVICE_TYPE_OPTIONS } from '../equipment/servicePlans/equipmentServicePlan.types.ts'
import type { ForecastAdjustedServicePlan } from '../equipment/servicePlans/servicePlanStatus.ts'
import { calculateHoursRemaining } from '../equipment/servicePlans/servicePlanStatus.ts'
import {
    MAINTENANCE_PROFILES,
    type MaintenanceProfile,
} from '../equipment/servicePlans/maintenanceConfiguration.ts'
import { getEquipmentOwnershipLabel } from '../equipment/types/equipmentOwnership.types.ts'
import {
    EQUIPMENT_SERVICING_STATUS_OPTIONS,
    resolveEquipmentServicingStatus,
} from '../equipment/types/equipmentServicingStatus.ts'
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
    'Site',
    'Ownership',
    'Servicing Status',
    'Maintenance Profile',
    'Last Known Hour Meter',
    'Hour Meter Recorded Date',
    'Last Completed Service',
    'Last Completed Service Hours',
    'Last Completed Service Date',
    'Next Service',
    'Next Service Due Hours',
    'Next Service Due Date',
    'Hours Remaining',
    'Service Timing Status',
    'Operational Deferral Count',
    'Technical Due Hours Before Deferral',
    'Meter Warning',
] as const

const serviceTypeRank = new Map(SERVICE_TYPE_OPTIONS.map((option, index) => [option.value, index]))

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

function maintenanceProfileLabel(value?: MaintenanceProfile | null) {
    return ({
        [MAINTENANCE_PROFILES.HIGH_USAGE]: 'High Usage',
        [MAINTENANCE_PROFILES.STANDARD]: 'Standard',
        [MAINTENANCE_PROFILES.LOW_USAGE]: 'Low Usage',
        [MAINTENANCE_PROFILES.CUSTOM]: 'Custom',
    } as Record<MaintenanceProfile, string>)[value ?? MAINTENANCE_PROFILES.STANDARD]
}

function latestCompletedService(plans: readonly EquipmentServicePlan[]) {
    return [...plans]
        .filter((plan) => plan.gr_lastcompleteddate || plan.gr_lastcompletedhours != null)
        .sort((left, right) => (right.gr_lastcompleteddate ?? '').localeCompare(left.gr_lastcompleteddate ?? '')
            || (serviceTypeRank.get(right.gr_servicetype) ?? 0) - (serviceTypeRank.get(left.gr_servicetype) ?? 0))[0] ?? null
}

function dateOnly(value?: string | null) {
    return value?.slice(0, 10) ?? ''
}

export function customerServicingCsvText(
    equipment: readonly Equipment[],
    maintenanceByEquipment: ReadonlyMap<string, CustomerEquipmentMaintenance>,
) {
    const rows = equipment.map((item) => {
        const maintenance = maintenanceByEquipment.get(item.gr_equipmentid)
        const plans = maintenance?.plans ?? []
        const primary = maintenance?.primary ?? null
        const lastCompleted = latestCompletedService(plans)
        const meterBasis = resolveCustomerServicingMeterBasis(item.gr_currenthourmeter, plans)
        const dueDate = primary?.suggestedService?.date ?? primary?.plan.gr_nextduedate ?? null
        const remaining = primary && meterBasis.effectiveHours != null
            ? calculateHoursRemaining(meterBasis.effectiveHours, primary.plan.gr_nextduehours)
            : null
        const servicingStatus = resolveEquipmentServicingStatus(item.gr_servicingstatus)
        const servicingStatusLabel = EQUIPMENT_SERVICING_STATUS_OPTIONS
            .find((option) => option.value === servicingStatus)?.label ?? ''
        const deferral = primary?.plan.operationalDeferral

        return csvRow([
            item.gr_fleet,
            item.gr_serial,
            item.gr_make,
            item.gr_model,
            item.gr_Site?.gr_name,
            getEquipmentOwnershipLabel(item.gr_ownershiptype),
            servicingStatusLabel,
            maintenanceProfileLabel(item.gr_maintenanceprofile),
            item.gr_currenthourmeter,
            dateOnly(item.gr_currenthourmeterrecordeddate),
            serviceTypeLabel(lastCompleted?.gr_servicetype),
            lastCompleted?.gr_lastcompletedhours,
            dateOnly(lastCompleted?.gr_lastcompleteddate),
            serviceTypeLabel(primary?.plan.gr_servicetype),
            primary?.plan.gr_nextduehours,
            dateOnly(dueDate),
            remaining,
            primary?.status ?? 'Needs setup',
            deferral?.count,
            deferral?.technicalDueHours,
            meterBasis.isStale && meterBasis.highestCompletedHours != null
                ? `Saved hour meter is below completed-service evidence (${meterBasis.highestCompletedHours} h)`
                : '',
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
