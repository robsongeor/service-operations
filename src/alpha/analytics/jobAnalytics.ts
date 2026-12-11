import type { JobType } from '../jobs/types/jobType.types.ts'
import type { JobBookAnalyticsRecord } from './jobBookAnalyticsApi.ts'

export type AnalyticsGranularity = 'day' | 'week' | 'month'

export type JobAnalyticsPeriod = Readonly<{
    key: string
    startDate: string
    endDate: string
    count: number
    voidCount: number
    typeCounts: ReadonlyMap<JobType | 'unset', number>
    changeFromPrevious: number | null
}>

export type JobBookAnalytics = Readonly<{
    granularity: AnalyticsGranularity
    periods: readonly JobAnalyticsPeriod[]
    totalJobs: number
    voidCount: number
    averagePerMonth: number
    trendPercent: number | null
    busiestPeriod: JobAnalyticsPeriod
    maximumPeriodCount: number
    latestJobs: readonly JobBookAnalyticsRecord[]
}>

function asDate(value: string) {
    return new Date(`${value}T12:00:00Z`)
}

function dateKey(value: Date) {
    return value.toISOString().slice(0, 10)
}

function addDays(value: Date, days: number) {
    const result = new Date(value)
    result.setUTCDate(result.getUTCDate() + days)
    return result
}

function startOfWeek(value: Date) {
    const result = new Date(value)
    result.setUTCDate(result.getUTCDate() - ((result.getUTCDay() + 6) % 7))
    return result
}

function startOfMonth(value: Date) {
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), 1, 12))
}

function addMonths(value: Date, months: number) {
    return new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth() + months, 1, 12))
}

export function analyticsGranularity(startDate: string, endDate: string): AnalyticsGranularity {
    const days = Math.round((asDate(endDate).getTime() - asDate(startDate).getTime()) / 86_400_000) + 1
    if (days <= 45) return 'day'
    if (days <= 180) return 'week'
    return 'month'
}

export function analyticsPeriodsForDisplay(
    periods: readonly JobAnalyticsPeriod[],
    granularity: AnalyticsGranularity,
) {
    return granularity === 'day' ? periods.filter((period) => period.count > 0) : periods
}

function periodStart(value: Date, granularity: AnalyticsGranularity) {
    if (granularity === 'week') return startOfWeek(value)
    if (granularity === 'month') return startOfMonth(value)
    return value
}

function nextPeriod(value: Date, granularity: AnalyticsGranularity) {
    if (granularity === 'week') return addDays(value, 7)
    if (granularity === 'month') return addMonths(value, 1)
    return addDays(value, 1)
}

export function buildJobBookAnalytics(
    records: readonly JobBookAnalyticsRecord[],
    startDate: string,
    endDate: string,
    requestedGranularity?: AnalyticsGranularity,
): JobBookAnalytics {
    const granularity = requestedGranularity ?? analyticsGranularity(startDate, endDate)
    const selectedStart = asDate(startDate)
    const selectedEnd = asDate(endDate)
    const periodStarts: Date[] = []
    for (let current = periodStart(selectedStart, granularity); current <= selectedEnd; current = nextPeriod(current, granularity)) {
        periodStarts.push(current)
    }
    const matchingRecords = records.filter((record) => record.date >= startDate && record.date <= endDate)
    const periods = periodStarts.map((start, index): JobAnalyticsPeriod => {
        const next = nextPeriod(start, granularity)
        const periodStartDate = index === 0 ? startDate : dateKey(start)
        const naturalEnd = dateKey(addDays(next, -1))
        const periodEndDate = naturalEnd > endDate ? endDate : naturalEnd
        const rows = matchingRecords.filter((record) => record.date >= periodStartDate && record.date <= periodEndDate)
        const activeRows = rows.filter((record) => !record.void)
        const typeCounts = new Map<JobType | 'unset', number>()
        for (const record of activeRows) typeCounts.set(record.jobType, (typeCounts.get(record.jobType) ?? 0) + 1)
        return {
            key: dateKey(start),
            startDate: periodStartDate,
            endDate: periodEndDate,
            count: activeRows.length,
            voidCount: rows.length - activeRows.length,
            typeCounts,
            changeFromPrevious: null,
        }
    }).map((period, index, all) => ({
        ...period,
        changeFromPrevious: index === 0 ? null : period.count - all[index - 1].count,
    }))
    const totalJobs = matchingRecords.filter((record) => !record.void).length
    const inclusiveDays = Math.max(1, Math.round((selectedEnd.getTime() - selectedStart.getTime()) / 86_400_000) + 1)
    const firstHalfDays = Math.floor(inclusiveDays / 2)
    const secondHalfStart = dateKey(addDays(selectedStart, firstHalfDays))
    const activeRecords = matchingRecords.filter((record) => !record.void)
    const firstRate = firstHalfDays
        ? activeRecords.filter((record) => record.date < secondHalfStart).length / firstHalfDays
        : 0
    const secondHalfDays = inclusiveDays - firstHalfDays
    const secondRate = secondHalfDays
        ? activeRecords.filter((record) => record.date >= secondHalfStart).length / secondHalfDays
        : 0
    const trendPercent = firstHalfDays === 0 || firstRate === 0
        ? null
        : Math.round(((secondRate - firstRate) / firstRate) * 100)
    const busiestPeriod = periods.reduce((busiest, period) => period.count > busiest.count ? period : busiest, periods[0])

    return {
        granularity,
        periods,
        totalJobs,
        voidCount: matchingRecords.length - totalJobs,
        averagePerMonth: Math.round((totalJobs / inclusiveDays) * 30.44 * 10) / 10,
        trendPercent,
        busiestPeriod,
        maximumPeriodCount: Math.max(1, ...periods.map((period) => period.count)),
        latestJobs: matchingRecords.slice().sort((left, right) => right.date.localeCompare(left.date) || right.jobNumber.localeCompare(left.jobNumber, undefined, { numeric: true })).slice(0, 20),
    }
}
