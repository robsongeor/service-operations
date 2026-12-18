import type { TechnicianLabourLine } from './technicianAnalyticsApi.ts'

export type TechnicianAnalyticsGranularity = 'day' | 'week' | 'month'

export type TechnicianSummary = Readonly<{
    technicianId: string
    technicianName: string
    jobCount: number
    jobDays: number
    activeDays: number
    activeWeeks: number
    averageJobsPerActiveDay: number
    averageJobsPerActiveWeek: number
    totalHours: number
}>

export type TechnicianActivityPeriod = Readonly<{
    key: string
    startDate: string
    endDate: string
    jobCount: number
    activeTechnicians: number
    hours: number
    changeFromPrevious: number | null
}>

export type TechnicianJobAnalytics = Readonly<{
    technicianCount: number
    jobCount: number
    jobDays: number
    activeDays: number
    averageJobsPerActiveTechnicianDay: number
    totalHours: number
    summaries: readonly TechnicianSummary[]
    periods: readonly TechnicianActivityPeriod[]
    maximumPeriodJobs: number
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

function periodStart(value: Date, granularity: TechnicianAnalyticsGranularity) {
    if (granularity === 'week') return startOfWeek(value)
    if (granularity === 'month') return startOfMonth(value)
    return value
}

function nextPeriod(value: Date, granularity: TechnicianAnalyticsGranularity) {
    if (granularity === 'week') return addDays(value, 7)
    if (granularity === 'month') return addMonths(value, 1)
    return addDays(value, 1)
}

function rounded(value: number, places = 1) {
    const multiplier = 10 ** places
    return Math.round(value * multiplier) / multiplier
}

function uniqueCount(values: readonly string[]) {
    return new Set(values).size
}

function weekKey(date: string) {
    return dateKey(startOfWeek(asDate(date)))
}

function technicianSummary(lines: readonly TechnicianLabourLine[]): TechnicianSummary {
    const first = lines[0]
    const activeDays = uniqueCount(lines.map((line) => line.workDate))
    const activeWeeks = uniqueCount(lines.map((line) => weekKey(line.workDate)))
    const jobDays = uniqueCount(lines.map((line) => `${line.workDate}|${line.jobNumber.toUpperCase()}`))
    const weeklyJobs = new Set(lines.map((line) => `${weekKey(line.workDate)}|${line.jobNumber.toUpperCase()}`)).size
    return {
        technicianId: first.technicianId,
        technicianName: first.technicianName,
        jobCount: uniqueCount(lines.map((line) => line.jobNumber.toUpperCase())),
        jobDays,
        activeDays,
        activeWeeks,
        averageJobsPerActiveDay: activeDays ? rounded(jobDays / activeDays) : 0,
        averageJobsPerActiveWeek: activeWeeks ? rounded(weeklyJobs / activeWeeks) : 0,
        totalHours: rounded(lines.reduce((total, line) => total + line.hours, 0), 2),
    }
}

export function buildTechnicianJobAnalytics(
    allLines: readonly TechnicianLabourLine[],
    startDate: string,
    endDate: string,
    granularity: TechnicianAnalyticsGranularity,
    technicianId?: string,
): TechnicianJobAnalytics {
    const rangeLines = allLines.filter((line) => line.workDate >= startDate && line.workDate <= endDate)
    const technicianGroups = new Map<string, TechnicianLabourLine[]>()
    for (const line of rangeLines) {
        const group = technicianGroups.get(line.technicianId) ?? []
        group.push(line)
        technicianGroups.set(line.technicianId, group)
    }
    const summaries = [...technicianGroups.values()]
        .map(technicianSummary)
        .sort((left, right) => right.jobCount - left.jobCount || right.totalHours - left.totalHours || left.technicianName.localeCompare(right.technicianName))
    const lines = technicianId ? rangeLines.filter((line) => line.technicianId === technicianId) : rangeLines
    const selectedStart = asDate(startDate)
    const selectedEnd = asDate(endDate)
    const periodStarts: Date[] = []
    for (let current = periodStart(selectedStart, granularity); current <= selectedEnd; current = nextPeriod(current, granularity)) {
        periodStarts.push(current)
    }
    const periods = periodStarts.map((start, index): TechnicianActivityPeriod => {
        const next = nextPeriod(start, granularity)
        const boundedStart = index === 0 ? startDate : dateKey(start)
        const naturalEnd = dateKey(addDays(next, -1))
        const boundedEnd = naturalEnd > endDate ? endDate : naturalEnd
        const periodLines = lines.filter((line) => line.workDate >= boundedStart && line.workDate <= boundedEnd)
        return {
            key: dateKey(start),
            startDate: boundedStart,
            endDate: boundedEnd,
            jobCount: uniqueCount(periodLines.map((line) => `${line.technicianId}|${line.jobNumber.toUpperCase()}`)),
            activeTechnicians: uniqueCount(periodLines.map((line) => line.technicianId)),
            hours: rounded(periodLines.reduce((total, line) => total + line.hours, 0), 2),
            changeFromPrevious: null,
        }
    }).map((period, index, all) => ({
        ...period,
        changeFromPrevious: index === 0 ? null : period.jobCount - all[index - 1].jobCount,
    }))
    const technicianDays = uniqueCount(lines.map((line) => `${line.technicianId}|${line.workDate}`))
    const jobDays = uniqueCount(lines.map((line) => `${line.technicianId}|${line.workDate}|${line.jobNumber.toUpperCase()}`))

    return {
        technicianCount: uniqueCount(lines.map((line) => line.technicianId)),
        jobCount: uniqueCount(lines.map((line) => `${line.technicianId}|${line.jobNumber.toUpperCase()}`)),
        jobDays,
        activeDays: uniqueCount(lines.map((line) => line.workDate)),
        averageJobsPerActiveTechnicianDay: technicianDays ? rounded(jobDays / technicianDays) : 0,
        totalHours: rounded(lines.reduce((total, line) => total + line.hours, 0), 2),
        summaries,
        periods,
        maximumPeriodJobs: Math.max(1, ...periods.map((period) => period.jobCount)),
    }
}
