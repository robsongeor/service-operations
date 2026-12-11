import { OPERATING_BRANCHES, type OperatingBranch } from '../../jobs/types/operatingBranch.types.ts'

export const ROLLING_PLANNER_WEEK_COUNT = 52

export type RollingPlannerRegion = 'auckland' | 'waikato' | 'hastings' | 'christchurch'
export type RollingPlannerLoadStatus = 'quiet' | 'balanced' | 'busy' | 'overloaded'

export type RollingPlannerWeek = {
    index: number
    startDate: string
    endDate: string
    monthLabel: string
    shortLabel: string
}

function parseDateOnly(value: string) {
    const normalized = value.slice(0, 10)
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(normalized)
    if (!match) return null
    const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    if (date.toISOString().slice(0, 10) !== normalized) return null
    return date
}

function dateOnly(date: Date) {
    return date.toISOString().slice(0, 10)
}

export function addDaysDateOnly(value: string, days: number) {
    const date = parseDateOnly(value)
    if (!date) return ''
    date.setUTCDate(date.getUTCDate() + days)
    return dateOnly(date)
}

export function mondayForDateOnly(value: string) {
    const date = parseDateOnly(value)
    if (!date) return ''
    const day = date.getUTCDay()
    date.setUTCDate(date.getUTCDate() + (day === 0 ? -6 : 1 - day))
    return dateOnly(date)
}

export function buildRollingWeeks(today: string, count = ROLLING_PLANNER_WEEK_COUNT): RollingPlannerWeek[] {
    const firstMonday = mondayForDateOnly(today)
    if (!firstMonday) return []
    return Array.from({ length: count }, (_, index) => {
        const startDate = addDaysDateOnly(firstMonday, index * 7)
        const endDate = addDaysDateOnly(startDate, 6)
        const start = parseDateOnly(startDate)!
        return {
            index,
            startDate,
            endDate,
            monthLabel: new Intl.DateTimeFormat('en-NZ', { month: 'short', year: 'numeric', timeZone: 'UTC' }).format(start),
            shortLabel: new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(start),
        }
    })
}

export function weekIndexForDate(date: string, firstMonday: string, count = ROLLING_PLANNER_WEEK_COUNT) {
    const value = parseDateOnly(date)
    const start = parseDateOnly(firstMonday)
    if (!value || !start) return -1
    const index = Math.floor((value.getTime() - start.getTime()) / (7 * 24 * 60 * 60 * 1000))
    return index >= 0 && index < count ? index : -1
}

export function plannerLoadStatus(count: number, target: number): RollingPlannerLoadStatus {
    if (count < target) return 'quiet'
    if (count === target) return 'balanced'
    if (count === target + 1) return 'busy'
    return 'overloaded'
}

export function plannerRegion(branch: OperatingBranch | null | undefined, siteText: string): { region: RollingPlannerRegion; source: 'job' | 'site-estimate' } {
    if (branch === OPERATING_BRANCHES.WAIKATO) return { region: 'waikato', source: 'job' }
    if (branch === OPERATING_BRANCHES.HASTINGS) return { region: 'hastings', source: 'job' }
    if (branch === OPERATING_BRANCHES.CHRISTCHURCH) return { region: 'christchurch', source: 'job' }
    if (branch === OPERATING_BRANCHES.AUCKLAND) return { region: 'auckland', source: 'job' }

    const text = siteText.toLowerCase()
    if (/(christchurch|canterbury|ashburton|timaru|dunedin|nelson|invercargill|south island)/.test(text)) return { region: 'christchurch', source: 'site-estimate' }
    if (/(hastings|napier|hawke|gisborne|havelock north)/.test(text)) return { region: 'hastings', source: 'site-estimate' }
    if (/(waikato|hamilton|cambridge|te awamutu|morrinsville|huntly|matamata|taup)/.test(text)) return { region: 'waikato', source: 'site-estimate' }
    return { region: 'auckland', source: 'site-estimate' }
}
