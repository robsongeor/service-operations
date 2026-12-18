import type { Equipment } from '../jobs/types/equipment.types.ts'
import type { Job } from '../jobs/types/job.types.ts'
import { JOB_STATUSES } from '../jobs/types/jobStatus.types.ts'
import { JOB_TYPES } from '../jobs/types/jobType.types.ts'
import { SERVICE_TYPE_OPTIONS, SERVICE_TYPES, type EquipmentServicePlan, type PlannedServiceType } from '../equipment/servicePlans/equipmentServicePlan.types.ts'
import { calculateEquipmentUsageForecast, resolveLatestHourMeterReading } from '../equipment/servicePlans/equipmentUsageForecast.ts'
import { resolveEffectiveServicePlans } from '../equipment/servicePlans/servicePlanCalculations.ts'
import {
    calculateForecastAdjustedServicePlan,
    calculatePrimaryForecastAdjustedService,
    SERVICE_STATUS_THRESHOLDS,
    type ForecastAdjustedServicePlan,
} from '../equipment/servicePlans/servicePlanStatus.ts'
import { resolveMaintenanceConfiguration } from '../equipment/servicePlans/maintenanceConfiguration.ts'
import {
    EQUIPMENT_SERVICING_STATUSES,
    resolveEquipmentServicingStatus,
    type EquipmentServicingStatus,
} from '../equipment/types/equipmentServicingStatus.ts'
import type { JobSaveInput } from '../jobs/types/jobSave.types.ts'
import type { OperatingBranch } from '../jobs/types/operatingBranch.types.ts'

export type ServicingRegisterStatus = 'overdue' | 'due' | 'due-soon' | 'in-progress' | 'ok' | 'setup-required' | 'not-active' | 'not-configured'
export type ServicingThresholdStatus = 'overdue' | 'due-soon' | 'current' | 'unavailable'

export type ServicingRegisterRow = {
    equipment: Equipment
    servicePlans: EquipmentServicePlan[]
    jobs: Job[]
    activeJob: Job | null
    primary: ForecastAdjustedServicePlan | null
    setupRequired: boolean
    missingServiceTypes: PlannedServiceType[]
    nextServiceType: PlannedServiceType | null
    createServiceType: PlannedServiceType | null
    currentHours: number | null
    currentHoursDate: string | null
    servicingStatus: EquipmentServicingStatus
    status: ServicingRegisterStatus
    hoursStatus: ServicingThresholdStatus
    dateStatus: ServicingThresholdStatus
}
const SERVICE_LEVEL_PRIORITY: Record<PlannedServiceType, number> = {
    [SERVICE_TYPES.A]: 1,
    [SERVICE_TYPES.B]: 2,
    [SERVICE_TYPES.C]: 3,
}

function highestDueServiceType(
    plans: readonly ForecastAdjustedServicePlan[],
    fallback: PlannedServiceType | null,
) {
    return plans
        .filter((plan) => plan.status === 'Due' || plan.status === 'Overdue')
        .sort((left, right) => SERVICE_LEVEL_PRIORITY[right.plan.gr_servicetype] - SERVICE_LEVEL_PRIORITY[left.plan.gr_servicetype])[0]
        ?.plan.gr_servicetype ?? fallback
}

export function servicingRowCanCreateJob(row: ServicingRegisterRow) {
    return row.servicingStatus === EQUIPMENT_SERVICING_STATUSES.ACTIVE
        && !row.activeJob
        && !row.setupRequired
        && row.createServiceType != null
        && (row.status === 'overdue' || row.status === 'due' || row.status === 'due-soon')
        && Boolean(row.equipment.gr_Site?.gr_siteid)
}

export function buildServicingJobInput(row: ServicingRegisterRow, operatingBranch: OperatingBranch): JobSaveInput {
    if (!servicingRowCanCreateJob(row) || row.createServiceType == null || !row.equipment.gr_Site?.gr_siteid) {
        throw new Error('Select only due active servicing equipment with a complete maintenance setup, site and no active Service Job.')
    }
    const serviceLabel = SERVICE_TYPE_OPTIONS.find((option) => option.value === row.createServiceType)?.label ?? 'Service'
    const equipmentLabel = row.equipment.gr_fleet || row.equipment.gr_serial || 'Equipment'
    return {
        jobNumber: '',
        orderNumber: '',
        description: `${serviceLabel} – ${equipmentLabel}`,
        jobType: JOB_TYPES.SERVICE,
        status: JOB_STATUSES.UNALLOCATED,
        operatingBranch,
        coordinatorManaged: true,
        equipmentId: row.equipment.gr_equipmentid,
        equipmentLocationHandled: true,
        siteId: row.equipment.gr_Site.gr_siteid,
        serviceType: row.createServiceType,
    }
}

function latestFirst(left: Job, right: Job) {
    return (right.createdon || '').localeCompare(left.createdon || '')
}

function rowStatus(servicingStatus: EquipmentServicingStatus, activeJob: Job | null, setupRequired: boolean, primary: ForecastAdjustedServicePlan | null): ServicingRegisterStatus {
    if (servicingStatus === EQUIPMENT_SERVICING_STATUSES.NOT_CONFIGURED) return 'not-configured'
    if (servicingStatus === EQUIPMENT_SERVICING_STATUSES.NOT_ACTIVE) return 'not-active'
    if (activeJob) return 'in-progress'
    if (setupRequired || !primary) return 'setup-required'
    if (primary.status === 'Overdue') return 'overdue'
    if (primary.status === 'Due') return 'due'
    if (primary.status === 'Due Soon') return 'due-soon'
    return 'ok'
}

function hoursThresholdStatus(currentHours: number | null, dueHours?: number | null): ServicingThresholdStatus {
    if (currentHours == null || dueHours == null) return 'unavailable'
    const remaining = dueHours - currentHours
    if (remaining <= 0) return 'overdue'
    if (remaining <= SERVICE_STATUS_THRESHOLDS.dueSoonHours) return 'due-soon'
    return 'current'
}

function dateThresholdStatus(dueDate: string | null | undefined, today: string): ServicingThresholdStatus {
    const date = dueDate?.slice(0, 10)
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return 'unavailable'
    const daysRemaining = Math.ceil((Date.parse(`${date}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000)
    if (daysRemaining <= 0) return 'overdue'
    if (daysRemaining <= 30) return 'due-soon'
    return 'current'
}

export function buildServicingRegisterRows(
    equipment: readonly Equipment[],
    servicePlans: readonly EquipmentServicePlan[],
    jobs: readonly Job[],
    today: string,
): ServicingRegisterRow[] {
    const plansByEquipment = new Map<string, EquipmentServicePlan[]>()
    servicePlans.forEach((plan) => {
        const equipmentId = plan._gr_equipment_value?.toLowerCase()
        if (!equipmentId) return
        plansByEquipment.set(equipmentId, [...(plansByEquipment.get(equipmentId) ?? []), plan])
    })
    const jobsByEquipment = new Map<string, Job[]>()
    jobs.forEach((job) => {
        const equipmentId = job.gr_Equipment?.gr_equipmentid?.toLowerCase()
        if (!equipmentId) return
        jobsByEquipment.set(equipmentId, [...(jobsByEquipment.get(equipmentId) ?? []), job])
    })

    return equipment
        .filter((item) => item.statecode == null || item.statecode === 0)
        .map((item) => {
            const equipmentId = item.gr_equipmentid.toLowerCase()
            const equipmentServicePlans = plansByEquipment.get(equipmentId) ?? []
            const servicingStatus = resolveEquipmentServicingStatus(item.gr_servicingstatus)
            const equipmentJobs = (jobsByEquipment.get(equipmentId) ?? []).sort(latestFirst)
            const activeJob = equipmentJobs.find((job) => job.gr_jobtype === JOB_TYPES.SERVICE
                && job.gr_status !== JOB_STATUSES.COMPLETE
                && job.gr_registrationvoid !== true) ?? null
            const latestReading = resolveLatestHourMeterReading(item, equipmentJobs)
            let primary: ForecastAdjustedServicePlan | null = null
            let createServiceType: PlannedServiceType | null = null
            let missingServiceTypes: PlannedServiceType[] = []
            if (servicingStatus === EQUIPMENT_SERVICING_STATUSES.ACTIVE) {
                const effectivePlans = resolveEffectiveServicePlans(equipmentServicePlans, item, equipmentJobs)
                const maintenanceConfiguration = resolveMaintenanceConfiguration(item)
                const configuredServiceTypes = new Set(maintenanceConfiguration.activeServiceTypes)
                const activePlansByType = new Map(effectivePlans
                    .filter((plan) => plan.gr_active)
                    .map((plan) => [plan.gr_servicetype, plan]))
                missingServiceTypes = maintenanceConfiguration.activeServiceTypes.filter((serviceType) => {
                    const plan = activePlansByType.get(serviceType)
                    return !plan || (plan.gr_nextduehours == null && !plan.gr_nextduedate)
                })
                const equipmentWithCurrentReading = latestReading
                    ? { ...item, gr_currenthourmeter: latestReading.hours, gr_currenthourmeterrecordeddate: latestReading.date }
                    : item
                const forecast = calculateEquipmentUsageForecast(equipmentWithCurrentReading, equipmentJobs)
                primary = calculatePrimaryForecastAdjustedService(effectivePlans, equipmentWithCurrentReading, forecast, today)
                const evaluatedPlans = effectivePlans
                    .filter((plan) => plan.gr_active && configuredServiceTypes.has(plan.gr_servicetype))
                    .filter((plan) => plan.gr_nextduehours != null || plan.gr_nextduedate)
                    .map((plan) => calculateForecastAdjustedServicePlan(plan, equipmentWithCurrentReading, forecast, today))
                createServiceType = highestDueServiceType(evaluatedPlans, primary?.plan.gr_servicetype ?? null)
            }
            return {
                equipment: item,
                servicePlans: equipmentServicePlans,
                jobs: equipmentJobs,
                activeJob,
                primary,
                setupRequired: missingServiceTypes.length > 0,
                missingServiceTypes,
                nextServiceType: primary?.plan.gr_servicetype ?? null,
                createServiceType,
                currentHours: latestReading?.hours ?? null,
                currentHoursDate: latestReading?.date ?? null,
                servicingStatus,
                status: rowStatus(servicingStatus, activeJob, missingServiceTypes.length > 0, primary),
                hoursStatus: hoursThresholdStatus(latestReading?.hours ?? null, primary?.plan.gr_nextduehours),
                dateStatus: dateThresholdStatus(primary?.plan.gr_nextduedate, today),
            }
        })
}
