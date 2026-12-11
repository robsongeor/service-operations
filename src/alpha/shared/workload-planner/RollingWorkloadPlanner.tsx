import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { currentNewZealandDateOnly } from '../dates/dateOnly'
import {
    buildRollingWeeks,
    plannerLoadStatus,
    weekIndexForDate,
    type RollingPlannerRegion,
    type RollingPlannerWeek,
} from './workloadPlannerModel'
import './RollingWorkloadPlanner.css'

export type RollingWorkloadPlannerItem = {
    id: string
    date: string
    region: RollingPlannerRegion
}

type Props<T extends RollingWorkloadPlannerItem> = {
    title: string
    description: string
    itemLabel: string
    itemLabelPlural: string
    dateLabel: string
    regionNote: string
    items: readonly T[]
    renderItem: (item: T, week: RollingPlannerWeek | undefined) => ReactNode
}

const regions: { value: 'all' | RollingPlannerRegion; label: string }[] = [
    { value: 'all', label: 'All regions' },
    { value: 'auckland', label: 'Auckland' },
    { value: 'waikato', label: 'Waikato' },
    { value: 'hastings', label: 'Hastings' },
    { value: 'christchurch', label: 'Christchurch' },
]

function formatDate(value: string) {
    const date = new Date(`${value}T00:00:00Z`)
    return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date)
}

export default function RollingWorkloadPlanner<T extends RollingWorkloadPlannerItem>({
    title,
    description,
    itemLabel,
    itemLabelPlural,
    dateLabel,
    regionNote,
    items,
    renderItem,
}: Props<T>) {
    const weeks = useMemo(() => buildRollingWeeks(currentNewZealandDateOnly()), [])
    const [region, setRegion] = useState<'all' | RollingPlannerRegion>('all')
    const [selectedWeek, setSelectedWeek] = useState<number | null>(null)
    const firstMonday = weeks[0]?.startDate ?? ''

    const regionItems = useMemo(() => items.filter((item) => region === 'all' || item.region === region), [items, region])
    const inHorizonItems = useMemo(() => regionItems.filter((item) => weekIndexForDate(item.date, firstMonday, weeks.length) >= 0), [firstMonday, regionItems, weeks.length])
    const target = Math.max(1, Math.ceil(inHorizonItems.length / weeks.length))
    const counts = useMemo(() => weeks.map((week) => inHorizonItems.filter((item) => weekIndexForDate(item.date, firstMonday, weeks.length) === week.index).length), [firstMonday, inHorizonItems, weeks])
    const statuses = counts.map((count) => plannerLoadStatus(count, target))
    const activeWeekIndex = selectedWeek ?? 0
    const activeWeek = weeks[activeWeekIndex]
    const activeItems = inHorizonItems.filter((item) => weekIndexForDate(item.date, firstMonday, weeks.length) === activeWeekIndex)
    const maxCount = Math.max(target + 2, ...counts, 1)
    const outsideHorizonCount = regionItems.length - inHorizonItems.length

    const monthGroups = useMemo(() => weeks.reduce<{ label: string; start: number; length: number }[]>((groups, week) => {
        const latest = groups.at(-1)
        if (latest?.label === week.monthLabel) latest.length += 1
        else groups.push({ label: week.monthLabel, start: week.index, length: 1 })
        return groups
    }, []), [weeks])

    return <section className="rolling-planner" aria-label={title}>
        <div className="rolling-planner-intro">
            <div>
                <span className="rolling-planner-kicker">Planning view</span>
                <h2>{title}</h2>
                <p>{description}</p>
            </div>
            <span className="rolling-planner-preview-badge">Read-only planning view</span>
        </div>

        <div className="rolling-planner-toolbar">
            <div className="rolling-planner-regions" aria-label="Planner region">{regions.map((option) => <button key={option.value} type="button" className={region === option.value ? 'active' : ''} aria-pressed={region === option.value} onClick={() => { setRegion(option.value); setSelectedWeek(null) }}>{option.label}</button>)}</div>
        </div>

        <p className="rolling-planner-region-note">{regionNote}</p>

        <div className="rolling-planner-summary">
            <article><span>{itemLabelPlural} in next 52 weeks</span><strong>{inHorizonItems.length}</strong><small>{outsideHorizonCount} outside this window or without a {dateLabel.toLowerCase()}</small></article>
            <article><span>Overloaded weeks</span><strong>{statuses.filter((status) => status === 'overloaded').length}</strong><small>More than {target + 1} planned</small></article>
            <article><span>Quiet weeks</span><strong>{statuses.filter((status) => status === 'quiet').length}</strong><small>Below the target of {target}</small></article>
            <article><span>Busiest week</span><strong>{Math.max(...counts, 0)}</strong><small>{itemLabelPlural.toLowerCase()} currently due together</small></article>
        </div>

        <div className="rolling-planner-chart-card">
            <div className="rolling-planner-legend" aria-label="Chart legend"><span className="quiet">Quiet</span><span className="balanced">Even load</span><span className="busy">Busy</span><span className="overloaded">Overloaded</span><span className="target">Even-load guide {target}</span></div>
            <div className="rolling-planner-scroll" tabIndex={0} aria-label={`52-week ${itemLabel.toLowerCase()} workload chart`}>
                <div className="rolling-planner-chart" style={{ '--planner-columns': weeks.length } as CSSProperties}>
                    <div className="rolling-planner-months">{monthGroups.map((group) => <span key={`${group.label}-${group.start}`} style={{ gridColumn: `${group.start + 1} / span ${group.length}` }}>{group.label}</span>)}</div>
                    <div className="rolling-planner-week-grid">{weeks.map((week) => {
                        const count = counts[week.index]
                        const status = statuses[week.index]
                        const barHeight = count === 0 ? 4 : Math.max(10, (count / maxCount) * 100)
                        const targetPosition = Math.min(100, (target / maxCount) * 100)
                        return <button key={week.startDate} type="button" className={`${status} ${activeWeekIndex === week.index ? 'selected' : ''}`} aria-label={`Week starting ${formatDate(week.startDate)}: ${count} ${itemLabelPlural.toLowerCase()}, ${status}`} onClick={() => setSelectedWeek(week.index)}>
                            <span className="rolling-planner-target-line" style={{ bottom: `${targetPosition}%` }} />
                            <span className="rolling-planner-bar" style={{ height: `${barHeight}%` }}><b>{count}</b></span>
                            <small>{week.shortLabel}</small>
                        </button>
                    })}</div>
                </div>
            </div>
        </div>

        {activeWeek && <div className="rolling-planner-week-detail">
            <div className="rolling-planner-week-heading">
                <div><span>Selected week</span><h3>{formatDate(activeWeek.startDate)} – {formatDate(activeWeek.endDate)}</h3></div>
                <div className={`rolling-planner-week-total ${statuses[activeWeekIndex]}`}><strong>{activeItems.length}</strong><span>{itemLabelPlural.toLowerCase()} / guide {target}</span></div>
            </div>
            <div className="rolling-planner-item-list">{activeItems.map((item) => {
                const originalWeek = weeks.find((week) => item.date >= week.startDate && item.date <= week.endDate)
                return <article key={item.id}>{renderItem(item, originalWeek)}</article>
            })}{activeItems.length === 0 && <div className="rolling-planner-empty">No {itemLabelPlural.toLowerCase()} are planned for this week. This is available capacity.</div>}</div>
        </div>}
    </section>
}
