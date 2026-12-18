import { canonicalJobStatus, JOB_STATUS_OPTIONS, type JobStatus } from './jobStatus.types.ts'
import { JOB_TYPES, type JobTypeFilter } from './jobType.types.ts'
import type { JobsDefaultView } from './jobsDefaultView.types.ts'
import type { CoordinationView } from './serviceCoordination.types.ts'

export const LEGACY_JOBS_VIEW_STATE_KEY = 'service-operations.jobs-view-state.v1'
export const LEGACY_SCOPED_JOBS_VIEW_STATE_KEY_PREFIX = 'service-operations.jobs-view-state.v2'
export const PREVIOUS_JOBS_VIEW_STATE_KEY_PREFIX = 'service-operations.jobs-view-state.v3'
export const JOBS_VIEW_STATE_KEY_PREFIX = 'service-operations.jobs-view-state.v4'

export type ScheduledJobsVisibility = 'all' | 'today' | 'today-tomorrow' | 'this-week'
export type JobsSortColumn = 'created' | 'status' | 'customer' | 'mechanic'

export type JobsViewState = {
    coordinationView: CoordinationView
    visibleStatuses: JobStatus[]
    selectedJobType: JobTypeFilter
    officeAttentionFilter: 'all' | 'required' | 'none'
    searchText: string
    scheduledJobsVisibility: ScheduledJobsVisibility
    sort: {
        column: JobsSortColumn
        direction: 'ascending' | 'descending'
    }
}

const jobStatuses = new Set<number>(JOB_STATUS_OPTIONS.map((status) => status.value))
const jobTypes = new Set<number>(Object.values(JOB_TYPES))

export const DEFAULT_JOBS_VIEW_STATE: JobsViewState = {
    coordinationView: 'branch',
    visibleStatuses: JOB_STATUS_OPTIONS.map((status) => status.value),
    selectedJobType: 'operational',
    officeAttentionFilter: 'all',
    searchText: '',
    scheduledJobsVisibility: 'all',
    sort: { column: 'status', direction: 'ascending' },
}

export function getJobsViewStateKey(storageId: string) {
    return `${JOBS_VIEW_STATE_KEY_PREFIX}.${storageId}`
}

function parseJobsViewState(raw: string | null): JobsViewState | null {
    try {
        if (!raw) return null
        const value = JSON.parse(raw) as Partial<JobsViewState>
        if (!value || typeof value !== 'object') return null
        const visibleStatuses = Array.isArray(value.visibleStatuses)
            ? [...new Set(value.visibleStatuses
                .filter((status): status is JobStatus => typeof status === 'number')
                .map(canonicalJobStatus)
                .filter((status) => jobStatuses.has(status)))]
            : DEFAULT_JOBS_VIEW_STATE.visibleStatuses
        const rawSelectedJobType: unknown = value.selectedJobType
        const selectedJobType = rawSelectedJobType === 'unconfirmed'
            ? 'operational'
            : rawSelectedJobType === 'all'
            || rawSelectedJobType === 'operational'
            || rawSelectedJobType === 'unnumbered'
            || (typeof rawSelectedJobType === 'number' && jobTypes.has(rawSelectedJobType))
            ? rawSelectedJobType as JobTypeFilter
            : DEFAULT_JOBS_VIEW_STATE.selectedJobType
        const officeAttentionFilter = value.officeAttentionFilter === 'required' || value.officeAttentionFilter === 'none'
            ? value.officeAttentionFilter
            : 'all'
        const validSortColumns = new Set<JobsSortColumn>(['created', 'status', 'customer', 'mechanic'])
        const column = validSortColumns.has(value.sort?.column as JobsSortColumn)
            ? value.sort?.column as JobsSortColumn
            : DEFAULT_JOBS_VIEW_STATE.sort.column
        const direction = value.sort?.direction === 'descending' ? 'descending' : 'ascending'
        const scheduledJobsVisibility: ScheduledJobsVisibility =
            value.scheduledJobsVisibility === 'today'
            || value.scheduledJobsVisibility === 'today-tomorrow'
            || value.scheduledJobsVisibility === 'this-week'
                ? value.scheduledJobsVisibility
                : 'all'

        return {
            coordinationView: value.coordinationView === 'watchlist' || value.coordinationView === 'all' || value.coordinationView === 'exceptions'
                ? value.coordinationView
                : 'branch',
            visibleStatuses,
            selectedJobType,
            officeAttentionFilter,
            searchText: typeof value.searchText === 'string' ? value.searchText : '',
            scheduledJobsVisibility,
            sort: { column, direction },
        }
    } catch {
        return null
    }
}

export function applyJobsDefaultView(defaultView: JobsDefaultView): JobsViewState {
    return {
        ...DEFAULT_JOBS_VIEW_STATE,
        selectedJobType: defaultView.selectedJobType,
        visibleStatuses: [...defaultView.visibleStatuses],
    }
}

export function restoreJobsViewState(storageKey: string, migrateLegacy = false): JobsViewState | null {
    try {
        const scopedValue = sessionStorage.getItem(storageKey)
        if (scopedValue !== null) return parseJobsViewState(scopedValue)

        if (migrateLegacy) {
            const storageId = storageKey.slice(`${JOBS_VIEW_STATE_KEY_PREFIX}.`.length)
            const previousKey = `${PREVIOUS_JOBS_VIEW_STATE_KEY_PREFIX}.${storageId}`
            const legacyScopedKey = `${LEGACY_SCOPED_JOBS_VIEW_STATE_KEY_PREFIX}.${storageId}`
            const previousValue = sessionStorage.getItem(previousKey)
            const legacyScopedValue = previousValue ?? sessionStorage.getItem(legacyScopedKey)
            if (legacyScopedValue !== null) {
                const migratedState = parseJobsViewState(legacyScopedValue)
                if (migratedState) {
                    if (migratedState.selectedJobType === 'all') migratedState.selectedJobType = 'operational'
                    sessionStorage.setItem(storageKey, JSON.stringify(migratedState))
                }
                sessionStorage.removeItem(previousKey)
                sessionStorage.removeItem(legacyScopedKey)
                return migratedState
            }
            const legacyValue = sessionStorage.getItem(LEGACY_JOBS_VIEW_STATE_KEY)
            if (legacyValue !== null) {
                const migratedState = parseJobsViewState(legacyValue)
                if (migratedState) {
                    if (migratedState.selectedJobType === 'all') migratedState.selectedJobType = 'operational'
                    sessionStorage.setItem(storageKey, JSON.stringify(migratedState))
                }
                sessionStorage.removeItem(LEGACY_JOBS_VIEW_STATE_KEY)
                return migratedState
            }
        }
    } catch {
        return null
    }

    return null
}
