import test from 'node:test'
import assert from 'node:assert/strict'
import { analyticsGranularity, analyticsPeriodsForDisplay, buildJobBookAnalytics } from '../src/alpha/analytics/jobAnalytics.ts'
import { mergeJobBookAnalyticsRecords, type JobBookAnalyticsRecord } from '../src/alpha/analytics/jobBookAnalyticsApi.ts'
import { JOB_TYPES } from '../src/alpha/jobs/types/jobType.types.ts'
import { createdOnDayFilter, createdOnRangeFilter } from '../src/alpha/job-book/jobBookDateFilters.ts'

function record(id: string, date: string, type: JobBookAnalyticsRecord['jobType'] = JOB_TYPES.SERVICE, voided = false): JobBookAnalyticsRecord {
    return { id, book: 'auckland', jobNumber: id, date, description: `Job ${id}`, jobType: type, void: voided }
}

test('analytics automatically groups short, medium and long date ranges', () => {
    assert.equal(analyticsGranularity('2026-12-01', '2026-12-31'), 'day')
    assert.equal(analyticsGranularity('2026-07-01', '2026-12-11'), 'week')
    assert.equal(analyticsGranularity('2025-12-01', '2026-12-11'), 'month')
})

test('analytics can be explicitly viewed by day, week or month', () => {
    const records = [record('100', '2026-12-01'), record('101', '2026-12-08')]

    assert.equal(buildJobBookAnalytics(records, '2026-12-01', '2026-12-31', 'day').periods.length, 31)
    assert.equal(buildJobBookAnalytics(records, '2026-12-01', '2026-12-31', 'week').granularity, 'week')
    assert.equal(buildJobBookAnalytics(records, '2026-12-01', '2026-12-31', 'month').periods.length, 1)
})

test('day display omits zero-Job dates without changing week or month periods', () => {
    const analytics = buildJobBookAnalytics([
        record('100', '2026-12-01'),
        record('101', '2026-12-03'),
    ], '2026-12-01', '2026-12-03', 'day')

    assert.deepEqual(analyticsPeriodsForDisplay(analytics.periods, 'day').map((period) => period.startDate), [
        '2026-12-01',
        '2026-12-03',
    ])
    assert.equal(analyticsPeriodsForDisplay(analytics.periods, 'week').length, 3)
})

test('Job Book analytics fills empty months and separates void history from work totals', () => {
    const analytics = buildJobBookAnalytics([
        record('100', '2026-01-04', JOB_TYPES.SERVICE),
        record('101', '2026-01-20', JOB_TYPES.BREAKDOWN),
        record('102', '2026-03-02', JOB_TYPES.SERVICE),
        record('103', '2026-03-03', JOB_TYPES.SERVICE, true),
    ], '2026-01-01', '2026-03-31')

    assert.equal(analytics.granularity, 'week')
    assert.equal(analytics.totalJobs, 3)
    assert.equal(analytics.voidCount, 1)
    assert.equal(analytics.periods.reduce((sum, period) => sum + period.count, 0), 3)
    assert.equal(analytics.periods.reduce((sum, period) => sum + period.voidCount, 0), 1)
    assert.ok(analytics.periods.some((period) => period.count === 0))
})

test('long-range analytics shows whether the second half has more or less work', () => {
    const analytics = buildJobBookAnalytics([
        record('100', '2025-01-05'),
        record('101', '2025-02-05'),
        record('102', '2025-08-05'),
        record('103', '2025-08-06'),
        record('104', '2025-09-05'),
        record('105', '2025-09-06'),
    ], '2025-01-01', '2025-12-31')

    assert.equal(analytics.granularity, 'month')
    assert.ok((analytics.trendPercent ?? 0) > 0)
    assert.equal(analytics.busiestPeriod.count, 2)
    assert.equal(analytics.latestJobs[0].jobNumber, '105')
})

test('Job Book date filters use inclusive Auckland calendar dates with an exclusive next-day bound', () => {
    const day = createdOnDayFilter('2026-12-11')
    const range = createdOnRangeFilter('2026-12-01', '2026-12-11')
    assert.match(day, /createdon ge 2026-12-10T11:00:00\.000Z/)
    assert.match(day, /createdon lt 2026-12-11T11:00:00\.000Z/)
    assert.match(range, /createdon ge 2026-11-30T11:00:00\.000Z/)
    assert.match(range, /createdon lt 2026-12-11T11:00:00\.000Z/)
})

test('Job Book analytics de-duplicates only records with the same explicit linked identity', () => {
    const ledger = record('job:linked-id', '2026-12-01', 'unset')
    const linkedJob = { ...record('job:linked-id', '2026-12-01', JOB_TYPES.BREAKDOWN), description: 'Current Job details' }
    const sameNumberWithoutLink = record('ledger:auckland:separate-id', '2026-12-01', 'unset')
    const merged = mergeJobBookAnalyticsRecords([[ledger, sameNumberWithoutLink], [linkedJob]])
    assert.equal(merged.length, 2)
    assert.equal(merged.find((item) => item.id === 'job:linked-id')?.jobType, JOB_TYPES.BREAKDOWN)
    assert.equal(merged.find((item) => item.id === 'job:linked-id')?.description, 'Current Job details')
})
