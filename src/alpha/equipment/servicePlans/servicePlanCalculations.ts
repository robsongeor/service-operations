import {
    SERVICE_INTERVAL_HOURS,
    SERVICE_TYPES,
    type EquipmentServicePlan,
    type PlannedServiceType,
    type ServicePlanDeferral,
    type ServicePlanCompletion,
    type ServiceType,
} from './equipmentServicePlan.types.ts'
import type { Equipment } from '../../jobs/types/equipment.types'
import type { Job } from '../../jobs/types/job.types'
import { JOB_STATUSES } from '../../jobs/types/jobStatus.types.ts'
import { JOB_TYPES } from '../../jobs/types/jobType.types.ts'
import { calculateNextDueDate, resolveMaintenanceConfiguration, resolveSatisfiedServiceLevels } from './maintenanceConfiguration.ts'
import {
    calculateEquipmentUsageForecast,
    calculateUsageAdjustedServiceInterval,
    estimateUsageThresholdDate,
    hasSubmittedJobCardReading,
    resolveLatestHourMeterReading,
} from './equipmentUsageForecast.ts'

const SERVICE_ORDER: PlannedServiceType[] = [SERVICE_TYPES.A, SERVICE_TYPES.B, SERVICE_TYPES.C]
const SERVICE_RANK = new Map(SERVICE_ORDER.map((serviceType, index) => [serviceType, index]))

type ServiceHistoryBaseline = {
    serviceType: PlannedServiceType
    lastCompletedDate?: string | null
    lastCompletedHours?: number | null
}

type ServiceCompletionEvidence = ServiceHistoryBaseline & {
    sourcePlanId?: string
    completedJob?: Job
    gr_LastCompletedJob?: EquipmentServicePlan['gr_LastCompletedJob']
    awaitingOfficeReview?: boolean
}

function selectLatestSatisfyingBaseline<T extends ServiceHistoryBaseline>(
    baselines: T[],
    targetType: PlannedServiceType,
    equipment?: Partial<Equipment> | null,
) {
    return baselines
        .filter((candidate) => candidate.lastCompletedDate
            && resolveSatisfiedServiceLevels(equipment, candidate.serviceType).includes(targetType))
        .sort((left, right) => {
            const dateComparison = right.lastCompletedDate!.slice(0, 10)
                .localeCompare(left.lastCompletedDate!.slice(0, 10))
            return dateComparison || SERVICE_ORDER.indexOf(right.serviceType) - SERVICE_ORDER.indexOf(left.serviceType)
        })[0]
}

export function cascadeServiceHistoryBaselines<T extends ServiceHistoryBaseline>(
    baselines: T[],
    equipment?: Partial<Equipment> | null,
): T[] {
    return baselines.map((baseline) => {
        const latest = selectLatestSatisfyingBaseline(baselines, baseline.serviceType, equipment)
        return latest ? {
            ...baseline,
            lastCompletedDate: latest.lastCompletedDate,
            lastCompletedHours: latest.lastCompletedHours,
        } : baseline
    })
}

export function resolveEffectiveServicePlans(
    plans: EquipmentServicePlan[],
    equipment?: Partial<Equipment> | null,
    jobs: readonly Job[] = [],
): EquipmentServicePlan[] {
    const configuration = resolveMaintenanceConfiguration(equipment)
    const equipmentId = equipment?.gr_equipmentid?.toLowerCase()
    const completedJobBaselines = jobs.filter((job) => job.gr_jobtype === JOB_TYPES.SERVICE
        && (job.gr_status === JOB_STATUSES.COMPLETE || hasSubmittedJobCardReading(job))
        && job.gr_hourmeter != null
        && job.gr_servicetype != null
        && job.gr_servicetype !== SERVICE_TYPES.NONE
        && job.gr_servicetype !== SERVICE_TYPES.CHECKOVER
        && Boolean(job.gr_completeddate || job.gr_hourmeterrecordeddate)
        && (!equipmentId || job.gr_Equipment?.gr_equipmentid.toLowerCase() === equipmentId))
        .map((job) => ({
            serviceType: job.gr_servicetype as PlannedServiceType,
            lastCompletedDate: (job.gr_completeddate || job.gr_hourmeterrecordeddate)!,
            lastCompletedHours: job.gr_hourmeter!,
            completedJob: job,
            awaitingOfficeReview: job.gr_status === JOB_STATUSES.COMPLETION_REVIEW,
        }))
    const savedPlanBaselines: ServiceCompletionEvidence[] = plans.map((candidate) => ({
        serviceType: candidate.gr_servicetype,
        lastCompletedDate: candidate.gr_lastcompleteddate,
        lastCompletedHours: candidate.gr_lastcompletedhours,
        sourcePlanId: candidate.gr_equipmentserviceplanid,
        gr_LastCompletedJob: candidate.gr_LastCompletedJob,
    }))
    const completionEvidenceByKey = new Map<string, ServiceCompletionEvidence>()
    ;[...savedPlanBaselines, ...completedJobBaselines].forEach((candidate) => {
        if (!candidate.lastCompletedDate || candidate.lastCompletedHours == null) return
        const key = `${candidate.serviceType}|${candidate.lastCompletedDate.slice(0, 10)}|${candidate.lastCompletedHours}`
        completionEvidenceByKey.set(key, candidate)
    })
    const completionEvidence = [...completionEvidenceByKey.values()]

    const applyOperationalDeferrals = (
        plan: EquipmentServicePlan,
        baseline: ServiceCompletionEvidence | undefined,
    ): EquipmentServicePlan => {
        const targetRank = SERVICE_RANK.get(plan.gr_servicetype) ?? 0
        const visitServiceType = [...configuration.activeServiceTypes]
            .sort((left, right) => (SERVICE_RANK.get(left) ?? 0) - (SERVICE_RANK.get(right) ?? 0))[0]
        const visitLevel = visitServiceType == null ? null : configuration.serviceLevels[visitServiceType]
        if (!baseline?.lastCompletedDate || baseline.lastCompletedHours == null || !visitLevel
            || targetRank <= (SERVICE_RANK.get(visitServiceType) ?? 0)) {
            return { ...plan, operationalDeferral: undefined }
        }

        const technicalDueHours = plan.gr_nextduehours
        const technicalDueDate = plan.gr_nextduedate
        let operationalDueHours = technicalDueHours
        let operationalDueDate = technicalDueDate
        let deferral: ServicePlanDeferral | undefined
        const activeTypes = new Set(configuration.activeServiceTypes)
        const baselineDate = baseline.lastCompletedDate.slice(0, 10)
        const lowerCompletions = completionEvidence
            .filter((candidate) => candidate.lastCompletedDate
                && candidate.lastCompletedHours != null
                && activeTypes.has(candidate.serviceType)
                && (SERVICE_RANK.get(candidate.serviceType) ?? 0) < targetRank
                && (candidate.lastCompletedDate.slice(0, 10) > baselineDate
                    || (candidate.lastCompletedDate.slice(0, 10) === baselineDate
                        && candidate.lastCompletedHours > baseline.lastCompletedHours!)))
            .sort((left, right) => left.lastCompletedDate!.slice(0, 10).localeCompare(right.lastCompletedDate!.slice(0, 10))
                || left.lastCompletedHours! - right.lastCompletedHours!)

        lowerCompletions.forEach((candidate) => {
            const nextVisitHours = candidate.lastCompletedHours! + visitLevel.hours
            const nextVisitDate = calculateNextDueDate(candidate.lastCompletedDate!, visitLevel.timeInterval)
            let changed = false
            if (operationalDueHours != null && nextVisitHours > operationalDueHours) {
                operationalDueHours = nextVisitHours
                changed = true
            }
            if (operationalDueDate && nextVisitDate && nextVisitDate > operationalDueDate) {
                operationalDueDate = nextVisitDate
                changed = true
            }
            if (!changed) return
            deferral = {
                count: (deferral?.count ?? 0) + 1,
                technicalDueHours,
                technicalDueDate,
                lastDeferredByServiceType: candidate.serviceType,
                lastDeferredDate: candidate.lastCompletedDate!.slice(0, 10),
                lastDeferredHours: candidate.lastCompletedHours!,
                lastDeferredJobId: candidate.completedJob?.gr_jobid,
                lastDeferredJobNumber: candidate.completedJob?.gr_jobnumber ?? candidate.gr_LastCompletedJob?.gr_jobnumber,
            }
        })

        return deferral ? {
            ...plan,
            gr_nextduehours: operationalDueHours,
            gr_nextduedate: operationalDueDate,
            operationalDeferral: deferral,
        } : { ...plan, operationalDeferral: undefined }
    }

    return plans.map((plan) => {
        const latest = selectLatestSatisfyingBaseline(completionEvidence, plan.gr_servicetype, equipment)
        if (!latest || latest.sourcePlanId === plan.gr_equipmentserviceplanid) {
            return applyOperationalDeferrals({
                ...plan,
                lastCompletionAwaitingReview: latest?.awaitingOfficeReview || undefined,
            }, latest)
        }
        const level = configuration.serviceLevels[plan.gr_servicetype]
        const completedHours = latest.lastCompletedHours
        const effectivePlan: EquipmentServicePlan = {
            ...plan,
            gr_lastcompleteddate: latest.lastCompletedDate,
            gr_lastcompletedhours: completedHours,
            gr_nextduehours: completedHours == null
                ? null
                : completedHours + (level?.hours ?? SERVICE_INTERVAL_HOURS[plan.gr_servicetype]),
            gr_nextduedate: latest.lastCompletedDate && level
                ? calculateNextDueDate(latest.lastCompletedDate, level.timeInterval)
                : null,
            gr_LastCompletedJob: latest.completedJob
                ? { gr_jobid: latest.completedJob.gr_jobid, gr_jobnumber: latest.completedJob.gr_jobnumber }
                : latest.gr_LastCompletedJob,
            lastCompletionAwaitingReview: latest.awaitingOfficeReview || undefined,
        }
        return applyOperationalDeferrals(effectivePlan, latest)
    })
}

export function getPlansToUpdate(serviceType: ServiceType, equipment?: Partial<Equipment> | null): PlannedServiceType[] {
    if (equipment) return resolveSatisfiedServiceLevels(equipment, serviceType)
    if (serviceType === SERVICE_TYPES.NONE || serviceType === SERVICE_TYPES.CHECKOVER) return []
    const completedIndex = SERVICE_ORDER.indexOf(serviceType as PlannedServiceType)
    return completedIndex < 0 ? [] : SERVICE_ORDER.slice(0, completedIndex + 1)
}

export function selectSatisfiedServicePlans<T extends { gr_servicetype: PlannedServiceType }>(
    plans: T[],
    serviceType: ServiceType,
    equipment?: Partial<Equipment> | null,
): T[] {
    const requiredTypes = getPlansToUpdate(serviceType, equipment)
    const plansByType = new Map(plans.map((plan) => [plan.gr_servicetype, plan]))
    const missingType = requiredTypes.find((type) => !plansByType.has(type))
    if (missingType != null) {
        throw new Error('The Equipment maintenance schedule is incomplete. Save its maintenance setup in the Job completion dialog before retrying.')
    }
    return requiredTypes.map((type) => plansByType.get(type)!)
}

export function calculateNextDueHours(
    serviceType: PlannedServiceType,
    completedHours: number,
    equipment?: Partial<Equipment> | null,
) {
    const configuredHours = resolveMaintenanceConfiguration(equipment).serviceLevels[serviceType]?.hours
    return completedHours + (configuredHours ?? SERVICE_INTERVAL_HOURS[serviceType])
}

export function applyServiceCompletion(
    plans: EquipmentServicePlan[],
    completion: ServicePlanCompletion,
    equipment?: Partial<Equipment> | null,
): EquipmentServicePlan[] {
    const configuration = resolveMaintenanceConfiguration(equipment)
    const types = new Set(getPlansToUpdate(completion.serviceType, equipment))
    return plans.map((plan) => types.has(plan.gr_servicetype) ? {
        ...plan,
        gr_lastcompleteddate: completion.completedDate,
        gr_lastcompletedhours: completion.hourMeter,
        gr_intervalhours: configuration.serviceLevels[plan.gr_servicetype]!.hours,
        gr_nextduehours: calculateNextDueHours(plan.gr_servicetype, completion.hourMeter, equipment),
        gr_nextduedate: calculateNextDueDate(completion.completedDate, configuration.serviceLevels[plan.gr_servicetype]!.timeInterval),
        gr_LastCompletedJob: { gr_jobid: completion.jobId },
    } : plan)
}

export function reconcileServicePlanConfiguration(
    plan: EquipmentServicePlan,
    equipment?: Partial<Equipment> | null,
): EquipmentServicePlan {
    const configuration = resolveMaintenanceConfiguration(equipment)
    const level = configuration.serviceLevels[plan.gr_servicetype]
    if (!level) return { ...plan, gr_active: false }
    const nextDueHours = plan.gr_lastcompletedhours != null
        ? plan.gr_lastcompletedhours + level.hours
        : plan.gr_nextduehours != null && plan.gr_intervalhours != null
            ? plan.gr_nextduehours - plan.gr_intervalhours + level.hours
            : plan.gr_nextduehours
    const nextDueDate = plan.gr_lastcompleteddate
        ? calculateNextDueDate(plan.gr_lastcompleteddate, level.timeInterval)
        : plan.gr_nextduedate
    return {
        ...plan,
        gr_active: true,
        gr_intervalhours: level.hours,
        gr_nextduehours: nextDueHours,
        gr_nextduedate: nextDueDate,
    }
}

export function recalculateServicePlanDueDates(
    equipment: Equipment,
    plans: EquipmentServicePlan[],
    jobs: readonly Job[],
): EquipmentServicePlan[] {
    const configuration = resolveMaintenanceConfiguration(equipment)
    const forecast = calculateEquipmentUsageForecast(equipment, jobs)
    const currentHours = resolveLatestHourMeterReading(equipment, jobs)?.hours
        ?? equipment.gr_currenthourmeter
        ?? 0
    return plans.map((plan) => {
        const level = configuration.serviceLevels[plan.gr_servicetype]
        if (!plan.gr_active || !level) return plan
        const interval = calculateUsageAdjustedServiceInterval(forecast, level.hours, level.timeInterval)
        const projectedDate = interval.source === 'usage'
            ? estimateUsageThresholdDate(forecast, currentHours, plan.gr_nextduehours)
            : null
        const fallbackDate = plan.gr_lastcompleteddate
            ? calculateNextDueDate(plan.gr_lastcompleteddate, level.timeInterval)
            : plan.gr_nextduedate ?? null
        const nextDueDate = projectedDate && fallbackDate
            ? projectedDate < fallbackDate ? projectedDate : fallbackDate
            : projectedDate ?? fallbackDate
        return { ...plan, gr_nextduedate: nextDueDate }
    })
}

export function calculateIncreasingHourMeter(currentHours: number | null | undefined, jobHours: number) {
    return Math.max(currentHours ?? 0, jobHours)
}
