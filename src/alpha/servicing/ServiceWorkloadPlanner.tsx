import { useMemo } from 'react'
import RollingWorkloadPlanner from '../shared/workload-planner/RollingWorkloadPlanner'
import { plannerRegion, type RollingPlannerRegion } from '../shared/workload-planner/workloadPlannerModel'
import { SERVICE_TYPE_OPTIONS } from '../equipment/servicePlans/equipmentServicePlan.types'
import { EQUIPMENT_SERVICING_STATUSES } from '../equipment/types/equipmentServicingStatus'
import { calculateHoursRemaining } from '../equipment/servicePlans/servicePlanStatus'
import { formatWofDateOnly } from '../wof/utils/wofRules'
import type { ServicingRegisterRow, ServicingRegisterStatus } from './servicingRegister'

type ServicePlannerItem = {
    id: string
    date: string
    region: RollingPlannerRegion
    fleet: string
    serial: string
    customer: string
    site: string
    serviceLabel: string
    dueHours: number | null
    remainingHours: number | null
    status: ServicingRegisterStatus
    deferralCount: number
}

const statusLabels: Record<ServicingRegisterStatus, string> = {
    overdue: 'Overdue',
    due: 'Due',
    'due-soon': 'Due Soon',
    'in-progress': 'In Progress',
    ok: 'Current',
    'setup-required': 'Setup Required',
    'not-active': 'Not Active',
    'not-configured': 'Not Configured',
}

function serviceTypeLabel(value?: number | null) {
    return SERVICE_TYPE_OPTIONS.find((option) => option.value === value)?.label ?? 'Service'
}

export default function ServiceWorkloadPlanner({ rows }: { rows: readonly ServicingRegisterRow[] }) {
    const items = useMemo<ServicePlannerItem[]>(() => rows
        .filter((row) => row.servicingStatus === EQUIPMENT_SERVICING_STATUSES.ACTIVE)
        .map((row) => {
            const site = row.equipment.gr_Site?.gr_name || 'No site recorded'
            const address = row.activeJob?.gr_Site?.gr_address || row.equipment.gr_Site?.gr_address || site
            const resolvedRegion = plannerRegion(row.activeJob?.gr_operatingbranch, `${site} ${address}`)
            const dueHours = row.primary?.plan.gr_nextduehours ?? null
            return {
                id: row.equipment.gr_equipmentid,
                date: row.primary?.suggestedService?.date ?? row.primary?.plan.gr_nextduedate?.slice(0, 10) ?? '',
                region: resolvedRegion.region,
                fleet: row.equipment.gr_fleet || row.equipment.gr_serial || 'Unnamed equipment',
                serial: row.equipment.gr_serial || 'No serial recorded',
                customer: row.equipment.gr_Site?.gr_Customer?.gr_name || 'No customer recorded',
                site,
                serviceLabel: serviceTypeLabel(row.nextServiceType),
                dueHours,
                remainingHours: row.currentHours != null ? calculateHoursRemaining(row.currentHours, dueHours) : null,
                status: row.status,
                deferralCount: row.primary?.plan.operationalDeferral?.count ?? 0,
            }
        }), [rows])

    return <RollingWorkloadPlanner
        title="52-week Service workload"
        description="See where upcoming A, B and C Services cluster so workshop capacity can be planned and suitable visits can be brought forward when a later week is overloaded."
        itemLabel="Service"
        itemLabelPlural="Services"
        dateLabel="service due date"
        regionNote="Region comes from the linked Service Job where available. Missing regions are estimated from the equipment Site address."
        items={items}
        renderItem={(item, originalWeek) => <>
            <div className="rolling-planner-equipment"><strong>{item.fleet}</strong><span>{item.serial}</span></div>
            <div><strong>{item.customer}</strong><span>{item.site}</span></div>
            <div><span>Service due</span><strong>{item.date ? formatWofDateOnly(item.date) : 'Not scheduled'}</strong></div>
            <div><span>{item.serviceLabel}</span><strong>{item.dueHours == null ? 'Hours unavailable' : `At ${item.dueHours.toLocaleString('en-NZ')} h`}</strong><span>{originalWeek?.shortLabel || 'Outside window'}</span></div>
            <div><span>Status</span><strong>{statusLabels[item.status]}</strong><span>{item.remainingHours == null ? 'Hours unavailable' : `${Math.abs(item.remainingHours).toLocaleString('en-NZ')} h ${item.remainingHours <= 0 ? 'overdue' : 'remaining'}`}{item.deferralCount > 0 ? ` · Deferred ×${item.deferralCount}` : ''}</span></div>
        </>}
    />
}
