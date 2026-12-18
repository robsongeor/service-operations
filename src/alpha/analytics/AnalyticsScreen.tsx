import { type FormEvent, useMemo, useState } from 'react'
import PageHeader from '../shared/page-header/PageHeader'
import { useOperationalScreenReady } from '../shared/data/OperationalScreenPerformanceContext'
import { JOB_TYPE_OPTIONS, getJobTypeLabel, type JobType } from '../jobs/types/jobType.types'
import {
    availableJobBooks,
    type JobBookKey,
} from '../job-book/jobBookConfig.ts'
import {
    analyticsPeriodsForDisplay,
    buildJobBookAnalytics,
    type AnalyticsGranularity,
    type JobAnalyticsPeriod,
} from './jobAnalytics.ts'
import { useJobBookAnalytics } from './useJobBookAnalytics.ts'
import TechnicianAnalyticsView from './TechnicianAnalyticsView.tsx'
import { useTechnicianAnalytics } from './useTechnicianAnalytics.ts'
import './AnalyticsScreen.css'

const dateFormatter = new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' })
const shortDateFormatter = new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short' })
const monthFormatter = new Intl.DateTimeFormat('en-NZ', { month: 'short', year: 'numeric' })
const compactMonthFormatter = new Intl.DateTimeFormat('en-NZ', { month: 'short', year: '2-digit' })

const TYPE_TONES: Readonly<Record<JobType | 'unset', string>> = {
    122830000: 'coral',
    122830001: 'teal',
    122830002: 'indigo',
    122830003: 'amber',
    122830004: 'slate',
    122830005: 'blue',
    122830006: 'plum',
    unset: 'grey',
}

type Range = { startDate: string; endDate: string }
type BookSelection = 'all' | JobBookKey
type GranularitySelection = 'auto' | AnalyticsGranularity
type AnalyticsView = 'job-book' | 'technicians'

const GRANULARITY_OPTIONS: readonly Readonly<{ value: GranularitySelection; label: string }>[] = [
    { value: 'auto', label: 'Auto' },
    { value: 'day', label: 'Day' },
    { value: 'week', label: 'Week' },
    { value: 'month', label: 'Month' },
]

function dateOnly(value = new Date()) {
    const year = value.getFullYear()
    const month = String(value.getMonth() + 1).padStart(2, '0')
    const day = String(value.getDate()).padStart(2, '0')
    return `${year}-${month}-${day}`
}

function monthsAgo(months: number) {
    const value = new Date()
    value.setDate(1)
    value.setMonth(value.getMonth() - months)
    return dateOnly(value)
}

function yearsAgo(years: number) {
    const value = new Date()
    value.setFullYear(value.getFullYear() - years)
    value.setDate(1)
    return dateOnly(value)
}

function asLocalDate(value: string) {
    return new Date(`${value}T12:00:00`)
}

function periodLabel(period: JobAnalyticsPeriod, granularity: AnalyticsGranularity, compact = false) {
    if (granularity === 'month') return (compact ? compactMonthFormatter : monthFormatter).format(asLocalDate(period.startDate))
    if (granularity === 'day') return (compact ? shortDateFormatter : dateFormatter).format(asLocalDate(period.startDate))
    return `${shortDateFormatter.format(asLocalDate(period.startDate))} – ${shortDateFormatter.format(asLocalDate(period.endDate))}`
}

function trendCopy(value: number | null) {
    if (value === null) return { value: '—', detail: 'Not enough comparable history', tone: 'neutral' }
    if (value > 0) return { value: `+${value}%`, detail: 'More work in the second half', tone: 'up' }
    if (value < 0) return { value: `${value}%`, detail: 'Less work in the second half', tone: 'down' }
    return { value: '0%', detail: 'Work volume is steady', tone: 'neutral' }
}

export default function AnalyticsScreen() {
    const books = useMemo(() => availableJobBooks(), [])
    const defaultRange = useMemo<Range>(() => ({ startDate: monthsAgo(11), endDate: dateOnly() }), [])
    const [draftRange, setDraftRange] = useState(defaultRange)
    const [range, setRange] = useState(defaultRange)
    const [rangeError, setRangeError] = useState('')
    const [bookSelection, setBookSelection] = useState<BookSelection>('all')
    const [granularitySelection, setGranularitySelection] = useState<GranularitySelection>('auto')
    const [view, setView] = useState<AnalyticsView>('job-book')
    const selectedBooks = useMemo(
        () => bookSelection === 'all' ? books : books.filter((book) => book.key === bookSelection),
        [bookSelection, books],
    )
    const data = useJobBookAnalytics(selectedBooks, range.startDate, range.endDate, view === 'job-book')
    const technicianData = useTechnicianAnalytics(selectedBooks, range.startDate, range.endDate, view === 'technicians')
    const activeData = view === 'job-book' ? data : technicianData
    useOperationalScreenReady('Analytics', !activeData.isLoading)
    const analytics = useMemo(
        () => buildJobBookAnalytics(
            data.records,
            range.startDate,
            range.endDate,
            granularitySelection === 'auto' ? undefined : granularitySelection,
        ),
        [data.records, granularitySelection, range.endDate, range.startDate],
    )
    const trend = trendCopy(analytics.trendPercent)
    const displayedPeriods = analyticsPeriodsForDisplay(analytics.periods, analytics.granularity)
    const visibleTypes = [...JOB_TYPE_OPTIONS, { label: 'Not set', value: 'unset' as const }]
        .filter(({ value }) => displayedPeriods.some((period) => (period.typeCounts.get(value) ?? 0) > 0))
    const axisStep = Math.max(1, Math.ceil(displayedPeriods.length / 14))
    const graphMinWidth = analytics.granularity === 'day'
        ? Math.max(720, Math.ceil(displayedPeriods.length / 366) * 720)
        : Math.max(720, displayedPeriods.length * (displayedPeriods.length > 36 ? 30 : 46))
    const chartAxisMaximum = Math.max(10, Math.ceil(analytics.maximumPeriodCount / 10) * 10)
    const chartAxisTicks = [1, .75, .5, .25, 0].map((ratio) => Math.round(chartAxisMaximum * ratio))

    const applyRange = (event: FormEvent) => {
        event.preventDefault()
        if (!draftRange.startDate || !draftRange.endDate || draftRange.startDate > draftRange.endDate) {
            setRangeError('Choose a start date that is on or before the end date.')
            return
        }
        setRangeError('')
        setRange(draftRange)
    }

    const applyPreset = (startDate: string) => {
        const next = { startDate, endDate: dateOnly() }
        setDraftRange(next)
        setRange(next)
        setRangeError('')
    }

    return <main className="analytics-page">
        <PageHeader
            eyebrow="Private workspace"
            title="Operations analytics"
            subtitle={view === 'job-book'
                ? 'Track whether incoming Job Book work is increasing or decreasing over time.'
                : 'Compare Jobs actually worked by each technician using posted GreenTree labour.'}
            actions={<button
                className="analytics-refresh"
                type="button"
                onClick={() => void activeData.refetch()}
                disabled={activeData.isLoading || activeData.isRefreshing}
            >{activeData.isRefreshing ? 'Refreshing…' : 'Refresh data'}</button>}
        />

        <nav className="analytics-view-tabs" aria-label="Analytics view">
            <button type="button" className={view === 'job-book' ? 'active' : ''} aria-current={view === 'job-book' ? 'page' : undefined} onClick={() => setView('job-book')}>
                <strong>Incoming work</strong><span>Jobs created in each Job Book</span>
            </button>
            <button type="button" className={view === 'technicians' ? 'active' : ''} aria-current={view === 'technicians' ? 'page' : undefined} onClick={() => setView('technicians')}>
                <strong>By technician</strong><span>Jobs worked and GreenTree hours</span>
            </button>
        </nav>

        <section className="analytics-filter-card" aria-labelledby="analytics-range-heading">
            <div className="analytics-filter-copy">
                <span>Reporting period</span>
                <h2 id="analytics-range-heading">{view === 'job-book' ? 'Choose the dates you want to compare' : 'Choose when the work was performed'}</h2>
                <p>{view === 'job-book' ? 'Choose any date range, then view the results by day, week or month.' : 'Technician activity uses actual GreenTree timesheet work dates and positive labour hours.'}</p>
            </div>
            <form className="analytics-date-form" onSubmit={applyRange}>
                <label>Start date<input type="date" value={draftRange.startDate} max={draftRange.endDate} onChange={(event) => setDraftRange((current) => ({ ...current, startDate: event.target.value }))} /></label>
                <label>End date<input type="date" value={draftRange.endDate} min={draftRange.startDate} onChange={(event) => setDraftRange((current) => ({ ...current, endDate: event.target.value }))} /></label>
                {books.length > 1 && <label>Job Book<select value={bookSelection} onChange={(event) => setBookSelection(event.target.value as BookSelection)}>
                    <option value="all">All Job Books</option>
                    {books.map((book) => <option value={book.key} key={book.key}>{book.label}</option>)}
                </select></label>}
                <button type="submit">Apply dates</button>
            </form>
            <div className="analytics-presets" aria-label="Date range shortcuts">
                <button type="button" onClick={() => applyPreset(monthsAgo(2))}>Last 3 months</button>
                <button type="button" onClick={() => applyPreset(monthsAgo(5))}>Last 6 months</button>
                <button type="button" onClick={() => applyPreset(monthsAgo(11))}>Last 12 months</button>
                <button type="button" onClick={() => applyPreset(yearsAgo(3))}>Last 3 years</button>
                <button type="button" onClick={() => applyPreset(yearsAgo(5))}>Last 5 years</button>
            </div>
            {rangeError && <p className="analytics-range-error" role="alert">{rangeError}</p>}
        </section>

        {view === 'technicians' ? technicianData.isLoading ? <section className="analytics-state" aria-live="polite">
            <span className="analytics-state-pulse" aria-hidden="true" />
            <div><h2>Reading technician labour</h2><p>Loading posted GreenTree activity for the selected reporting period.</p></div>
        </section> : technicianData.error ? <section className="analytics-state error" role="alert">
            <div><h2>Technician analytics could not be loaded</h2><p>{technicianData.error}</p></div>
            <button type="button" onClick={() => void technicianData.refetch()}>Try again</button>
        </section> : <TechnicianAnalyticsView key={`${range.startDate}:${range.endDate}:${bookSelection}`} lines={technicianData.lines} startDate={range.startDate} endDate={range.endDate} />
        : data.isLoading ? <section className="analytics-state" aria-live="polite">
            <span className="analytics-state-pulse" aria-hidden="true" />
            <div><h2>Reading the Job Book</h2><p>Loading entries from {dateFormatter.format(asLocalDate(range.startDate))} to {dateFormatter.format(asLocalDate(range.endDate))}.</p></div>
        </section> : data.error ? <section className="analytics-state error" role="alert">
            <div><h2>Job Book analytics could not be loaded</h2><p>{data.error}</p></div>
            <button type="button" onClick={() => void data.refetch()}>Try again</button>
        </section> : <>
            <section className="analytics-context-strip">
                <div><span>{bookSelection === 'all' ? (books.length === 1 ? `${books[0].label} Job Book` : 'All Job Books') : `${selectedBooks[0]?.label} Job Book`}</span><strong>{dateFormatter.format(asLocalDate(range.startDate))} – {dateFormatter.format(asLocalDate(range.endDate))}</strong></div>
                <p>Grouped by <strong>{analytics.granularity}</strong> · void entries are excluded from work totals</p>
            </section>

            <section className="analytics-metrics" aria-label="Job Book summary">
                <article><span>Jobs in range</span><strong>{analytics.totalJobs.toLocaleString()}</strong><small>Non-void Job Book entries</small></article>
                <article className={`trend-${trend.tone}`}><span>Range trend</span><strong>{trend.value}</strong><small>{trend.detail}</small></article>
                <article><span>Monthly pace</span><strong>{analytics.averagePerMonth.toLocaleString()}</strong><small>Average Jobs per 30.4 days</small></article>
                <article><span>Busiest {analytics.granularity}</span><strong>{analytics.busiestPeriod.count.toLocaleString()}</strong><small>{periodLabel(analytics.busiestPeriod, analytics.granularity)}</small></article>
                <article><span>Void entries</span><strong>{analytics.voidCount.toLocaleString()}</strong><small>Retained as Job Book history</small></article>
            </section>

            <section className="analytics-chart-card">
                <div className="analytics-section-heading">
                    <div><span>Work volume</span><h2>Jobs created over time</h2></div>
                    <div className="analytics-chart-options">
                        <div className="analytics-granularity" role="group" aria-label="View graph by">
                            <span>View by</span>
                            {GRANULARITY_OPTIONS.map((option) => <button
                                type="button"
                                key={option.value}
                                className={granularitySelection === option.value ? 'active' : ''}
                                aria-pressed={granularitySelection === option.value}
                                onClick={() => setGranularitySelection(option.value)}
                            >{option.label}</button>)}
                        </div>
                        <p>The graph uses Job Book entry dates, not schedule dates. Scroll sideways for long reporting periods.</p>
                    </div>
                </div>
                <div className="analytics-chart-scroll">
                    <div className="analytics-chart-layout" style={{ minWidth: `${graphMinWidth}px` }}>
                        <div className="analytics-chart-scale" aria-label={`Jobs, from 0 to ${chartAxisMaximum}`}>
                            {chartAxisTicks.map((tick) => <span key={tick}>{tick}</span>)}
                        </div>
                        <div
                            className={`analytics-chart ${analytics.granularity === 'day' ? 'day-view' : ''}`}
                            style={{ gridTemplateColumns: analytics.granularity === 'day' ? `repeat(${Math.max(1, displayedPeriods.length)}, minmax(1px, 1fr))` : `repeat(${Math.max(1, displayedPeriods.length)}, minmax(24px, 1fr))` }}
                            role="img"
                            aria-label={`Stacked bar chart of Job Book Jobs by ${analytics.granularity}`}
                        >
                            {displayedPeriods.map((period, index) => <div className="analytics-chart-period" key={period.key}>
                                <div className="analytics-bar-area" aria-label={`${periodLabel(period, analytics.granularity)}: ${period.count} Jobs`}>
                                    <div className="analytics-bar" style={{ height: `${period.count ? Math.max(4, (period.count / chartAxisMaximum) * 100) : 1}%` }}>
                                        {visibleTypes.map(({ value, label }) => {
                                            const count = period.typeCounts.get(value) ?? 0
                                            return count > 0 && <span key={value} className={`tone-${TYPE_TONES[value]}`} style={{ height: `${(count / period.count) * 100}%` }} title={`${label}: ${count}`} />
                                        })}
                                    </div>
                                </div>
                                <small>{index % axisStep === 0 || index === displayedPeriods.length - 1 ? periodLabel(period, analytics.granularity, true) : ''}</small>
                            </div>)}
                        </div>
                    </div>
                </div>
                {visibleTypes.length > 0 && <div className="analytics-legend" aria-label="Job type legend">
                    {visibleTypes.map(({ value, label }) => <span key={value}><i className={`tone-${TYPE_TONES[value]}`} aria-hidden="true" />{label}</span>)}
                </div>}
            </section>

            <section className="analytics-breakdown-card">
                <div className="analytics-section-heading">
                    <div><span>Period breakdown</span><h2>Compare each {analytics.granularity}</h2></div>
                    <p>Change compares each period with the one immediately before it.</p>
                </div>
                <div className="analytics-table-wrap"><table>
                    <thead><tr><th>Period</th><th>Total Jobs</th><th>Change</th>{visibleTypes.map(({ value, label }) => <th key={value}>{label}</th>)}<th>Void</th></tr></thead>
                    <tbody>{displayedPeriods.slice().reverse().map((period) => <tr key={period.key}>
                        <td>{periodLabel(period, analytics.granularity)}</td><td><strong>{period.count}</strong></td>
                        <td className={period.changeFromPrevious == null ? '' : period.changeFromPrevious > 0 ? 'positive' : period.changeFromPrevious < 0 ? 'negative' : ''}>{period.changeFromPrevious == null ? '—' : `${period.changeFromPrevious > 0 ? '+' : ''}${period.changeFromPrevious}`}</td>
                        {visibleTypes.map(({ value }) => <td key={value}>{period.typeCounts.get(value) ?? 0}</td>)}<td>{period.voidCount}</td>
                    </tr>)}</tbody>
                </table></div>
            </section>

            <section className="analytics-latest-card">
                <div className="analytics-section-heading"><div><span>Recent activity</span><h2>Latest Jobs in this range</h2></div><p>Showing up to 20 of the newest Job Book entries.</p></div>
                {analytics.latestJobs.length ? <ul>{analytics.latestJobs.map((job) => <li key={job.id}>
                    <time dateTime={job.date}>{dateFormatter.format(asLocalDate(job.date))}</time>
                    <div><strong>{job.jobNumber || 'Number unavailable'}</strong><span>{job.description || 'No description recorded'}</span></div>
                    <span>{getJobTypeLabel(job.jobType === 'unset' ? undefined : job.jobType)}</span>
                    {job.void && <small>Void</small>}
                </li>)}</ul> : <p className="analytics-empty">No Job Book Jobs were created in this date range.</p>}
            </section>
        </>}
    </main>
}
