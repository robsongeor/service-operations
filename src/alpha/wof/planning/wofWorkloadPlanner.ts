import {
    ROLLING_PLANNER_WEEK_COUNT,
    buildRollingWeeks,
    plannerLoadStatus,
    plannerRegion,
    weekIndexForDate,
    type RollingPlannerLoadStatus,
    type RollingPlannerRegion,
    type RollingPlannerWeek,
} from '../../shared/workload-planner/workloadPlannerModel.ts'

export const WOF_PLANNER_WEEK_COUNT = ROLLING_PLANNER_WEEK_COUNT
export const buildRollingWofWeeks = buildRollingWeeks
export const wofPlannerLoadStatus = plannerLoadStatus
export const wofPlannerRegion = plannerRegion
export { weekIndexForDate }

export type WofPlannerRegion = RollingPlannerRegion
export type WofPlannerLoadStatus = RollingPlannerLoadStatus
export type WofPlannerWeek = RollingPlannerWeek

export type WofPlannerItem = {
    id: string
    date: string
    fleet: string
    registration: string
    customer: string
    site: string
    address: string
    expiryDate: string
    region: WofPlannerRegion
    regionSource: 'job' | 'site-estimate'
    workflowLabel: string
}
