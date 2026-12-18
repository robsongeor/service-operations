import type { EquipmentServicePlan } from '../equipment/servicePlans/equipmentServicePlan.types'

type CompletedHoursEvidence = Pick<EquipmentServicePlan, 'gr_lastcompletedhours'>

export type CustomerServicingMeterBasis = {
    effectiveHours: number | null
    highestCompletedHours: number | null
    isStale: boolean
}

function validHours(value?: number | null) {
    return value != null && Number.isFinite(value) && value >= 0 ? value : null
}

/**
 * Customer Servicing must not present an unknown meter as zero. When a saved
 * meter exists but is below completed-service evidence, use that evidence only
 * as the display/calculation floor; the underlying Equipment row is unchanged.
 */
export function resolveCustomerServicingMeterBasis(
    currentHourMeter: number | null | undefined,
    plans: readonly CompletedHoursEvidence[],
): CustomerServicingMeterBasis {
    const currentHours = validHours(currentHourMeter)
    const completedHours = plans
        .map((plan) => validHours(plan.gr_lastcompletedhours))
        .filter((hours): hours is number => hours != null)
    const highestCompletedHours = completedHours.length ? Math.max(...completedHours) : null

    if (currentHours == null) {
        return { effectiveHours: null, highestCompletedHours, isStale: false }
    }
    if (highestCompletedHours != null && highestCompletedHours > currentHours) {
        return { effectiveHours: highestCompletedHours, highestCompletedHours, isStale: true }
    }
    return { effectiveHours: currentHours, highestCompletedHours, isStale: false }
}
