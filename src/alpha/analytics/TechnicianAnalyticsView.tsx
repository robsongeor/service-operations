import { useMemo, useState } from 'react'
import { buildTechnicianJobAnalytics, type TechnicianAnalyticsGranularity, type TechnicianSummary } from './technicianJobAnalytics.ts'
import { TECHNICIAN_ANALYTICS_START_DATE, type TechnicianLabourLine } from './technicianAnalyticsApi.ts'

const dateFormatter = new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short', year: 'numeric' })
const shortDateFormatter = new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short' })
const monthFormatter = new Intl.DateTimeFormat('en-NZ', { month: 'short', year: 'numeric' })

type SortKey = 'name' | 'jobs' | 'day' | 'week' | 'hours'

type Props = Readonly<{
    lines: readonly TechnicianLabourLine[]
    startDate: string
    endDate: string
}>

function asLocalDate(value: string) {
    return new Date(`${value}T12:00:00`)
}

function periodLabel(startDate: string, endDate: string, granularity: TechnicianAnalyticsGranularity, compact = false) {
    if (granularity === 'month') return monthFormatter.format(asLocalDate(startDate))
    if (granularity === 'day') return (compact ? shortDateFormatter : dateFormatter).format(asLocalDate(startDate))
    return `${shortDateFormatter.format(asLocalDate(startDate))} – ${shortDateFormatter.format(asLocalDate(endDate))}`
}

function sortedSummaries(summaries: readonly TechnicianSummary[], sortKey: SortKey) {
    return summaries.slice().sort((left, right) => {
        if (sortKey === 'name') return left.technicianName.localeCompare(right.technicianName)
        if (sortKey === 'day') return right.averageJobsPerActiveDay - left.averageJobsPerActiveDay || right.jobCount - left.jobCount
        if (sortKey === 'week') return right.averageJobsPerActiveWeek - left.averageJobsPerActiveWeek || right.jobCount - left.jobCount
        if (sortKey === 'hours') return right.totalHours - left.totalHours || right.jobCount - left.jobCount
        return right.jobCount - left.jobCount || right.totalHours - left.totalHours
    })
}

export default function TechnicianAnalyticsView({ lines, startDate, endDate }: Props) {
    const [granularity, setGranularity] = useState<TechnicianAnalyticsGranularity>('week')
    const [technicianId, setTechnicianId] = useState('all')
    const [sortKey, setSortKey] = useState<SortKey>('jobs')
    const analytics = useMemo(
        () => buildTechnicianJobAnalytics(lines, startDate, endDate, granularity, technicianId === 'all' ? undefined : technicianId),
        [endDate, granularity, lines, startDate, technicianId],
    )
    const selectedTechnician = analytics.summaries.find((summary) => summary.technicianId === technicianId)
    const summaries = sortedSummaries(analytics.summaries, sortKey)
    const displayedPeriods = granularity === 'day'
        ? analytics.periods.filter((period) => period.jobCount > 0)
        : analytics.periods
    const axisMaximum = Math.max(5, Math.ceil(analytics.maximumPeriodJobs / 5) * 5)
    const axisTicks = [1, .75, .5, .25, 0].map((ratio) => Math.round(axisMaximum * ratio))
    const graphMinWidth = granularity === 'day'
        ? Math.max(720, displayedPeriods.length * 22)
        : Math.max(720, displayedPeriods.length * 54)
    const axisStep = Math.max(1, Math.ceil(displayedPeriods.length / 14))
    const selectionLabel = selectedTechnician?.technicianName ?? 'All technicians'
    const beforeCoverage = startDate < TECHNICIAN_ANALYTICS_START_DATE

    return <>
        {beforeCoverage && <section className="analytics-coverage-note">
            GreenTree technician history begins on <strong>{dateFormatter.format(asLocalDate(TECHNICIAN_ANALYTICS_START_DATE))}</strong>. Earlier dates in this range are not treated as zero activity.
        </section>}

        <section className="analytics-context-strip">
            <div><span>Actual GreenTree labour</span><strong>{selectionLabel}</strong></div>
            <label className="analytics-technician-filter">Technician<select value={technicianId} onChange={(event) => setTechnicianId(event.target.value)}>
                <option value="all">All technicians</option>
                {analytics.summaries.slice().sort((left, right) => left.technicianName.localeCompare(right.technicianName)).map((summary) => <option key={summary.technicianId} value={summary.technicianId}>{summary.technicianName}</option>)}
            </select></label>
        </section>

        <section className="analytics-metrics" aria-label="Technician activity summary">
            <article><span>{technicianId === 'all' ? 'Active technicians' : 'Technician'}</span><strong>{technicianId === 'all' ? analytics.technicianCount : (selectedTechnician ? '1' : '0')}</strong><small>Staff with positive GreenTree labour</small></article>
            <article><span>Jobs worked</span><strong>{analytics.jobCount.toLocaleString()}</strong><small>{technicianId === 'all' ? 'Distinct technician and Job combinations' : 'Distinct Jobs with posted labour'}</small></article>
            <article><span>Job-days</span><strong>{analytics.jobDays.toLocaleString()}</strong><small>A Job counts once on each day it was worked</small></article>
            <article><span>Jobs per active day</span><strong>{analytics.averageJobsPerActiveTechnicianDay.toLocaleString()}</strong><small>Average per technician-day with labour</small></article>
            <article><span>Labour hours</span><strong>{analytics.totalHours.toLocaleString()}</strong><small>Positive hours posted in GreenTree</small></article>
        </section>

        <section className="analytics-chart-card">
            <div className="analytics-section-heading">
                <div><span>Technician activity</span><h2>Jobs worked over time</h2></div>
                <div className="analytics-chart-options">
                    <div className="analytics-granularity" role="group" aria-label="View technician activity by">
                        <span>View by</span>
                        {(['day', 'week', 'month'] as const).map((option) => <button
                            type="button"
                            key={option}
                            className={granularity === option ? 'active' : ''}
                            aria-pressed={granularity === option}
                            onClick={() => setGranularity(option)}
                        >{option[0].toUpperCase() + option.slice(1)}</button>)}
                    </div>
                    <p>Each Job is counted once per technician in each period, even when several timesheet lines were posted.</p>
                </div>
            </div>
            {displayedPeriods.length ? <div className="analytics-chart-scroll">
                <div className="analytics-chart-layout" style={{ minWidth: `${graphMinWidth}px` }}>
                    <div className="analytics-chart-scale" aria-label={`Jobs worked, from 0 to ${axisMaximum}`}>{axisTicks.map((tick) => <span key={tick}>{tick}</span>)}</div>
                    <div className={`analytics-chart technician ${granularity === 'day' ? 'day-view' : ''}`} style={{ gridTemplateColumns: `repeat(${displayedPeriods.length}, minmax(${granularity === 'day' ? 8 : 28}px, 1fr))` }} role="img" aria-label={`Bar chart of Jobs worked by ${granularity}`}>
                        {displayedPeriods.map((period, index) => <div className="analytics-chart-period" key={period.key}>
                            <div className="analytics-bar-area" aria-label={`${periodLabel(period.startDate, period.endDate, granularity)}: ${period.jobCount} Jobs, ${period.hours} hours`}>
                                <div className="analytics-bar tone-teal" style={{ height: `${period.jobCount ? Math.max(4, (period.jobCount / axisMaximum) * 100) : 1}%` }} />
                            </div>
                            <small>{index % axisStep === 0 || index === displayedPeriods.length - 1 ? periodLabel(period.startDate, period.endDate, granularity, true) : ''}</small>
                        </div>)}
                    </div>
                </div>
            </div> : <p className="analytics-empty">No positive GreenTree labour was posted in this date range.</p>}
        </section>

        <section className="analytics-breakdown-card">
            <div className="analytics-section-heading">
                <div><span>Technician comparison</span><h2>Jobs and hours by technician</h2></div>
                <p>Daily and weekly averages use only periods where that technician posted labour.</p>
            </div>
            {summaries.length ? <div className="analytics-table-wrap"><table>
                <thead><tr>
                    <th><button type="button" onClick={() => setSortKey('name')} aria-pressed={sortKey === 'name'}>Technician</button></th>
                    <th><button type="button" onClick={() => setSortKey('jobs')} aria-pressed={sortKey === 'jobs'}>Jobs worked</button></th>
                    <th>Active days</th><th>Job-days</th>
                    <th><button type="button" onClick={() => setSortKey('day')} aria-pressed={sortKey === 'day'}>Avg / active day</button></th>
                    <th><button type="button" onClick={() => setSortKey('week')} aria-pressed={sortKey === 'week'}>Avg / active week</button></th>
                    <th><button type="button" onClick={() => setSortKey('hours')} aria-pressed={sortKey === 'hours'}>Hours</button></th>
                </tr></thead>
                <tbody>{summaries.map((summary) => <tr key={summary.technicianId} className={summary.technicianId === technicianId ? 'selected' : ''}>
                    <td><button className="analytics-technician-row-button" type="button" aria-pressed={summary.technicianId === technicianId} onClick={() => setTechnicianId(summary.technicianId)}>{summary.technicianName}</button>{summary.technicianId === technicianId && <small>Selected</small>}</td>
                    <td><strong>{summary.jobCount}</strong></td><td>{summary.activeDays}</td><td>{summary.jobDays}</td>
                    <td>{summary.averageJobsPerActiveDay}</td><td>{summary.averageJobsPerActiveWeek}</td><td>{summary.totalHours.toLocaleString()}</td>
                </tr>)}</tbody>
            </table></div> : <p className="analytics-empty">No technicians have positive GreenTree labour in this date range.</p>}
        </section>

        <section className="analytics-breakdown-card">
            <div className="analytics-section-heading"><div><span>Period breakdown</span><h2>{selectionLabel} by {granularity}</h2></div><p>For all technicians, one Job worked by two people counts once for each technician.</p></div>
            {displayedPeriods.length ? <div className="analytics-table-wrap"><table>
                <thead><tr><th>Period</th><th>Jobs worked</th><th>Change</th><th>Active technicians</th><th>Labour hours</th></tr></thead>
                <tbody>{displayedPeriods.slice().reverse().map((period) => <tr key={period.key}>
                    <td>{periodLabel(period.startDate, period.endDate, granularity)}</td><td><strong>{period.jobCount}</strong></td>
                    <td className={period.changeFromPrevious == null ? '' : period.changeFromPrevious > 0 ? 'positive' : period.changeFromPrevious < 0 ? 'negative' : ''}>{period.changeFromPrevious == null ? '—' : `${period.changeFromPrevious > 0 ? '+' : ''}${period.changeFromPrevious}`}</td>
                    <td>{period.activeTechnicians}</td><td>{period.hours.toLocaleString()}</td>
                </tr>)}</tbody>
            </table></div> : <p className="analytics-empty">No activity periods are available.</p>}
        </section>
    </>
}
