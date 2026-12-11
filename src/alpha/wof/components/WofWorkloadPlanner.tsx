import { useMemo } from 'react'
import RollingWorkloadPlanner from '../../shared/workload-planner/RollingWorkloadPlanner'
import type { Equipment } from '../../jobs/types/equipment.types'
import type { WofInspection, WofWorkflowStatus } from '../types/wof.types'
import { WOF_WORKFLOW_LABELS } from '../utils/wofRules'
import { wofPlannerRegion, type WofPlannerItem } from '../planning/wofWorkloadPlanner'

type WofWorkloadPlannerRow = {
    equipment: Equipment
    inspection?: WofInspection
    customer: string
    site: string
    workflow: WofWorkflowStatus
}

function formatDate(value: string) {
    const date = new Date(`${value}T00:00:00Z`)
    return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(date)
}

export default function WofWorkloadPlanner({ rows }: { rows: WofWorkloadPlannerRow[] }) {
    const items = useMemo<WofPlannerItem[]>(() => rows.map(({ equipment, inspection, customer, site, workflow }) => {
        const address = inspection?.gr_Job?.gr_Site?.gr_address || equipment.gr_Site?.gr_address || site
        const resolvedRegion = wofPlannerRegion(inspection?.gr_Job?.gr_operatingbranch, `${site} ${address}`)
        const expiryDate = equipment.gr_currentwofexpiry?.slice(0, 10) || ''
        return {
            id: equipment.gr_equipmentid,
            date: expiryDate,
            fleet: equipment.gr_fleet || equipment.gr_serial || 'Unnamed equipment',
            registration: equipment.gr_registrationnumber || 'Not recorded',
            customer: customer || 'No customer recorded',
            site: site || 'No site recorded',
            address: address || '',
            expiryDate,
            region: resolvedRegion.region,
            regionSource: resolvedRegion.source,
            workflowLabel: WOF_WORKFLOW_LABELS[workflow],
        }
    }), [rows])

    return <RollingWorkloadPlanner
        title="52-week WOF workload"
        description="See overloaded and quiet weeks so upcoming inspections can be scheduled more evenly while every legal expiry date remains fixed."
        itemLabel="WOF"
        itemLabelPlural="WOFs"
        dateLabel="WOF expiry"
        regionNote="Region comes from the linked WOF Job where available. Missing regions are estimated from the Site address."
        items={items}
        renderItem={(item, originalWeek) => <>
            <div className="rolling-planner-equipment"><strong>{item.fleet}</strong><span>{item.registration}</span></div>
            <div><strong>{item.customer}</strong><span>{item.site}</span></div>
            <div><span>WOF expiry</span><strong>{formatDate(item.expiryDate)}</strong></div>
            <div><span>Original expiry week</span><strong>{originalWeek?.shortLabel || 'Outside window'}</strong></div>
            <div><span>Status</span><strong>{item.workflowLabel}</strong></div>
        </>}
    />
}
