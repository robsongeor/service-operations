import assert from 'node:assert/strict'
import test from 'node:test'
import { SERVICE_TYPES } from '../src/alpha/equipment/servicePlans/equipmentServicePlan.types.ts'
import { MAINTENANCE_PROFILES } from '../src/alpha/equipment/servicePlans/maintenanceConfiguration.ts'
import { EQUIPMENT_OWNERSHIP_TYPES } from '../src/alpha/equipment/types/equipmentOwnership.types.ts'
import { EQUIPMENT_SERVICING_STATUSES } from '../src/alpha/equipment/types/equipmentServicingStatus.ts'
import type { Equipment } from '../src/alpha/jobs/types/equipment.types.ts'
import {
    CUSTOMER_SERVICING_CSV_COLUMNS,
    customerServicingCsvFilename,
    customerServicingCsvText,
    type CustomerEquipmentMaintenance,
} from '../src/alpha/customers/customerServicingCsv.ts'

const equipment: Equipment = {
    gr_equipmentid: 'equipment-1',
    gr_fleet: 'FN10',
    gr_serial: 'SERIAL-10',
    gr_make: '=unsafe',
    gr_model: 'FG25',
    gr_currenthourmeter: 100,
    gr_currenthourmeterrecordeddate: '2026-12-14T00:00:00Z',
    gr_servicingstatus: EQUIPMENT_SERVICING_STATUSES.ACTIVE,
    gr_maintenanceprofile: MAINTENANCE_PROFILES.STANDARD,
    gr_ownershiptype: EQUIPMENT_OWNERSHIP_TYPES.CUSTOMER_OWNED,
    gr_Site: { gr_siteid: 'site-1', gr_name: 'Main, Site' },
}

const maintenance = new Map<string, CustomerEquipmentMaintenance>([[equipment.gr_equipmentid, {
    plans: [{
        gr_equipmentserviceplanid: 'plan-1',
        gr_servicetype: SERVICE_TYPES.A,
        gr_intervalhours: 500,
        gr_lastcompleteddate: '2026-11-20',
        gr_lastcompletedhours: 120,
        gr_nextduehours: 500,
        gr_nextduedate: '2027-03-20',
        gr_active: true,
        operationalDeferral: {
            count: 2,
            technicalDueHours: 450,
            lastDeferredByServiceType: SERVICE_TYPES.B,
            lastDeferredDate: '2026-11-20',
            lastDeferredHours: 120,
        },
    }],
    primary: {
        plan: {
            gr_equipmentserviceplanid: 'plan-1',
            gr_servicetype: SERVICE_TYPES.A,
            gr_intervalhours: 500,
            gr_lastcompleteddate: '2026-11-20',
            gr_lastcompletedhours: 120,
            gr_nextduehours: 500,
            gr_nextduedate: '2027-03-20',
            gr_active: true,
            operationalDeferral: {
                count: 2,
                technicalDueHours: 450,
                lastDeferredByServiceType: SERVICE_TYPES.B,
                lastDeferredDate: '2026-11-20',
                lastDeferredHours: 120,
            },
        },
        adjustedInterval: null,
        estimatedHourDueDate: null,
        usesUsageSchedule: false,
        suggestedService: { date: '2027-03-20', basis: 'calendar', isOverdue: false, isDueToday: false },
        status: 'OK',
    },
}]])

test('Customer Servicing CSV exports the filtered servicing evidence shown by the dashboard', () => {
    const csv = customerServicingCsvText([equipment], maintenance)

    assert.ok(csv.startsWith(`\uFEFF${CUSTOMER_SERVICING_CSV_COLUMNS.join(',')}\r\n`))
    assert.match(csv, /FN10,SERIAL-10,'=unsafe,FG25,"Main, Site",Customer owned,Active servicing,Standard/)
    assert.match(csv, /,100,2026-12-14,A Service,120,2026-11-20,A Service,500,2027-03-20,380,OK,2,450,/)
    assert.match(csv, /Saved hour meter is below completed-service evidence \(120 h\)/)
    assert.ok(csv.endsWith('\r\n'))
})

test('Customer Servicing CSV keeps the supplied filtered and sorted row order', () => {
    const second = { ...equipment, gr_equipmentid: 'equipment-2', gr_fleet: 'FN2' }
    const csv = customerServicingCsvText([equipment, second], maintenance).split('\r\n')

    assert.match(csv[1], /^FN10,/)
    assert.match(csv[2], /^FN2,/)
})

test('Customer Servicing CSV filename is readable and safe', () => {
    assert.equal(
        customerServicingCsvFilename('Example / Customer', '2026-12-15'),
        'Example - Customer - Servicing - 2026-12-15.csv',
    )
})
