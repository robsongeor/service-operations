import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { buildServicingJobInput, buildServicingRegisterRows, servicingRowCanCreateJob } from '../src/alpha/servicing/servicingRegister.ts'
import { JOB_STATUSES } from '../src/alpha/jobs/types/jobStatus.types.ts'
import { JOB_TYPES } from '../src/alpha/jobs/types/jobType.types.ts'
import { SERVICE_TYPES, type EquipmentServicePlan } from '../src/alpha/equipment/servicePlans/equipmentServicePlan.types.ts'
import type { Equipment } from '../src/alpha/jobs/types/equipment.types.ts'
import type { Job } from '../src/alpha/jobs/types/job.types.ts'
import { EQUIPMENT_SERVICING_STATUSES } from '../src/alpha/equipment/types/equipmentServicingStatus.ts'
import { POWER_TYPES, SERVICE_PROGRAMMES } from '../src/alpha/equipment/servicePlans/maintenanceConfiguration.ts'
import { resolveGreenTreeServiceBaseline, resolveLatestGreenTreeHourMeter } from '../src/alpha/servicing/greenTreeEquipmentHistoryApi.ts'
import { OPERATING_BRANCHES } from '../src/alpha/jobs/types/operatingBranch.types.ts'

const EQUIPMENT: Equipment = {
    gr_equipmentid: 'equipment-1', gr_fleet: 'FN100', gr_serial: 'SER100', gr_make: 'Still', gr_model: 'RX',
    gr_currenthourmeter: 800, gr_currenthourmeterrecordeddate: '2026-01-01', statecode: 0,
    gr_servicingstatus: EQUIPMENT_SERVICING_STATUSES.ACTIVE,
    gr_serviceprogramme: SERVICE_PROGRAMMES.CUSTOM,
    gr_customaenabled: true, gr_custombenabled: false, gr_customcenabled: false,
    gr_Site: { gr_siteid: 'site-1', gr_name: 'Auckland', gr_Customer: { gr_customerid: 'customer-1', gr_name: 'Example' } },
}

const PLAN: EquipmentServicePlan = {
    gr_equipmentserviceplanid: 'plan-a', _gr_equipment_value: EQUIPMENT.gr_equipmentid,
    gr_servicetype: SERVICE_TYPES.A, gr_intervalhours: 250, gr_active: true,
    gr_lastcompleteddate: '2026-01-01', gr_lastcompletedhours: 750, gr_nextduehours: 1000, gr_nextduedate: '2027-01-01',
}

function job(overrides: Partial<Job>): Job {
    return {
        gr_jobid: crypto.randomUUID(), createdon: '2026-11-01T00:00:00Z', gr_jobnumber: '150000',
        gr_status: JOB_STATUSES.COMPLETE, gr_ordernumber: null, gr_description: 'Recorded work',
        gr_jobtype: JOB_TYPES.BREAKDOWN, gr_hourmeter: 960, gr_hourmeterrecordeddate: '2026-11-01',
        gr_completeddate: '2026-11-01', gr_Equipment: { gr_equipmentid: EQUIPMENT.gr_equipmentid, gr_fleet: 'FN100', gr_serial: 'SER100', gr_make: 'Still', gr_model: 'RX' },
        ...overrides,
    }
}

test('GreenTree fallback uses the newest dated exact SMR and ignores newer jobs without readings', () => {
    const reading = resolveLatestGreenTreeHourMeter({
        equipmentCode: 'FN2479',
        jobs: [
            { jobNumber: '146800', name: 'No meter', date: '2026-10-01', story: 'No reading', smr: null, smrStatus: 'missing' },
            { jobNumber: '146720', name: 'Latest meter', date: '2026-09-25', story: 'SMR 2,345 Hours', smr: 2345, smrStatus: 'exact' },
            { jobNumber: '143879', name: 'Older meter', date: '2026-05-23', story: 'SMR 1,685 Hours', smr: 1685, smrStatus: 'exact' },
        ],
    })
    assert.deepEqual(reading, { hours: 2345, date: '2026-09-25', sourceJobNumber: '146720' })
})
test('GreenTree service baseline action uses an exact SMR and deliberately falls back to zero', () => {
    const exact = resolveGreenTreeServiceBaseline(
        { jobNumber: '146720', name: 'Prep', date: '2026-09-25', story: 'SMR 2,345 Hours', smr: 2345, smrStatus: 'exact' },
        SERVICE_TYPES.C,
    )
    assert.deepEqual(exact, {
        serviceType: SERVICE_TYPES.C,
        date: '2026-09-25',
        hours: 2345,
        sourceJobNumber: '146720',
        usedExactSmr: true,
    })
    const missing = resolveGreenTreeServiceBaseline(
        { jobNumber: '146800', name: 'Prep', date: '2026-10-01', story: 'No reading', smr: null, smrStatus: 'missing' },
        SERVICE_TYPES.A,
    )
    assert.equal(missing?.hours, 0)
    assert.equal(missing?.usedExactSmr, false)
    assert.equal(resolveGreenTreeServiceBaseline(
        { jobNumber: 'open', name: 'Open', date: null, story: '', smr: null, smrStatus: 'missing' },
        SERVICE_TYPES.C,
    ), null)
})

test('servicing register uses Job-backed hours to identify upcoming maintenance', () => {
    const [row] = buildServicingRegisterRows([EQUIPMENT], [PLAN], [job({})], '2026-12-01')
    assert.equal(row.currentHours, 960)
    assert.equal(row.nextServiceType, SERVICE_TYPES.A)
    assert.equal(row.status, 'due-soon')
    assert.equal(row.hoursStatus, 'due-soon')
    assert.equal(row.dateStatus, 'current')
})

test('servicing register reports hour and calendar thresholds independently', () => {
    const calendarOverdue = { ...PLAN, gr_nextduehours: 1000, gr_nextduedate: '2026-11-01' }
    const [row] = buildServicingRegisterRows([EQUIPMENT], [calendarOverdue], [job({})], '2026-12-01')
    assert.equal(row.hoursStatus, 'due-soon')
    assert.equal(row.dateStatus, 'overdue')
    assert.equal(row.status, 'overdue')
})

test('servicing register marks hour and date thresholds due soon independently', () => {
    const nearlyDue = { ...PLAN, gr_nextduehours: 1000, gr_nextduedate: '2026-12-20' }
    const [row] = buildServicingRegisterRows([EQUIPMENT], [nearlyDue], [job({})], '2026-12-01')
    assert.equal(row.hoursStatus, 'due-soon')
    assert.equal(row.dateStatus, 'due-soon')
    assert.equal(row.status, 'due-soon')
})

test('bulk Service Job creation excludes machines that are not yet due', () => {
    const [row] = buildServicingRegisterRows([EQUIPMENT], [PLAN], [], '2026-12-01')
    assert.equal(row.status, 'ok')
    assert.equal(servicingRowCanCreateJob(row), false)
    assert.throws(() => buildServicingJobInput(row, OPERATING_BRANCHES.AUCKLAND), /due active servicing equipment/)
})

test('servicing register creates the highest service level when multiple levels are due', () => {
    const electric = {
        ...EQUIPMENT,
        gr_powertype: POWER_TYPES.ELECTRIC,
        gr_serviceprogramme: SERVICE_PROGRAMMES.ELECTRIC_STANDARD,
    }
    const aPlan = { ...PLAN, gr_nextduehours: 1000, gr_nextduedate: '2026-11-01' }
    const cPlan: EquipmentServicePlan = {
        gr_equipmentserviceplanid: 'plan-c',
        _gr_equipment_value: EQUIPMENT.gr_equipmentid,
        gr_servicetype: SERVICE_TYPES.C,
        gr_intervalhours: 3000,
        gr_active: true,
        gr_nextduehours: 3000,
        gr_nextduedate: '2026-11-01',
    }
    const [row] = buildServicingRegisterRows([electric], [aPlan, cPlan], [job({})], '2026-12-01')
    assert.equal(row.nextServiceType, SERVICE_TYPES.A)
    assert.equal(row.createServiceType, SERVICE_TYPES.C)
    assert.equal(servicingRowCanCreateJob(row), true)
    assert.deepEqual(buildServicingJobInput(row, OPERATING_BRANCHES.AUCKLAND), {
        jobNumber: '',
        orderNumber: '',
        description: 'C Service – FN100',
        jobType: JOB_TYPES.SERVICE,
        status: JOB_STATUSES.UNALLOCATED,
        operatingBranch: OPERATING_BRANCHES.AUCKLAND,
        coordinatorManaged: true,
        equipmentId: EQUIPMENT.gr_equipmentid,
        equipmentLocationHandled: true,
        siteId: 'site-1',
        serviceType: SERVICE_TYPES.C,
    })
})

test('an open Service Job takes precedence over due state', () => {
    const openService = job({
        gr_jobid: 'open-service', gr_jobnumber: '150001', gr_jobtype: JOB_TYPES.SERVICE,
        gr_servicetype: SERVICE_TYPES.A, gr_status: JOB_STATUSES.ALLOCATED,
        gr_hourmeter: null, gr_hourmeterrecordeddate: null, gr_completeddate: null,
        createdon: '2026-11-20T00:00:00Z',
    })
    const [row] = buildServicingRegisterRows([EQUIPMENT], [PLAN], [job({}), openService], '2026-12-01')
    assert.equal(row.status, 'in-progress')
    assert.equal(row.activeJob?.gr_jobid, 'open-service')
    assert.equal(servicingRowCanCreateJob(row), false)
})

test('active servicing without an active plan stays visible for maintenance setup', () => {
    const [row] = buildServicingRegisterRows([EQUIPMENT], [], [], '2026-12-01')
    assert.equal(row.status, 'setup-required')
    assert.equal(row.nextServiceType, null)
})

test('active servicing requires a usable plan for every service in its programme', () => {
    const electric = {
        ...EQUIPMENT,
        gr_powertype: POWER_TYPES.ELECTRIC,
        gr_serviceprogramme: SERVICE_PROGRAMMES.ELECTRIC_STANDARD,
    }
    const [row] = buildServicingRegisterRows([electric], [PLAN], [], '2026-12-01')
    assert.equal(row.primary?.plan.gr_servicetype, SERVICE_TYPES.A)
    assert.equal(row.setupRequired, true)
    assert.deepEqual(row.missingServiceTypes, [SERVICE_TYPES.C])
    assert.equal(row.status, 'setup-required')
})

test('servicing participation is explicit and defaults missing values to not configured', () => {
    const rows = buildServicingRegisterRows([
        { ...EQUIPMENT, gr_equipmentid: 'equipment-unconfigured', gr_servicingstatus: null },
        { ...EQUIPMENT, gr_equipmentid: 'equipment-inactive', gr_servicingstatus: EQUIPMENT_SERVICING_STATUSES.NOT_ACTIVE },
    ], [], [], '2026-12-01')
    assert.equal(rows[0].status, 'not-configured')
    assert.equal(rows[0].servicingStatus, EQUIPMENT_SERVICING_STATUSES.NOT_CONFIGURED)
    assert.equal(rows[1].status, 'not-active')
})

test('replacement screen owns servicing navigation and prefilled Service Job creation', () => {
    const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8')
    const sidebar = readFileSync(new URL('../src/Sidebar.tsx', import.meta.url), 'utf8')
    const screen = readFileSync(new URL('../src/alpha/servicing/ServicingScreen.tsx', import.meta.url), 'utf8')
    const register = readFileSync(new URL('../src/alpha/servicing/servicingRegister.ts', import.meta.url), 'utf8')
    const servicePlanner = readFileSync(new URL('../src/alpha/servicing/ServiceWorkloadPlanner.tsx', import.meta.url), 'utf8')
    const greenTreeHistory = readFileSync(new URL('../src/alpha/servicing/GreenTreeMaintenanceHistoryPanel.tsx', import.meta.url), 'utf8')
    const equipmentDrawer = readFileSync(new URL('../src/alpha/equipment/components/EquipmentDrawer.tsx', import.meta.url), 'utf8')
    assert.match(app, /path="\/servicing" element=\{<ServicingScreen/)
    assert.doesNotMatch(app, /MaintenanceBookingScreen|GreentreeEquipmentTestScreen/)
    assert.match(sidebar, /label: 'Servicing'.*path: '\/servicing'/)
    assert.doesNotMatch(sidebar, /Maintenance Booking|Greentree Review/)
    assert.match(screen, /jobType: JOB_TYPES\.SERVICE, serviceType:/)
    assert.match(screen, /Create \{serviceTypeLabel\(row\.createServiceType\)\} Job/)
    assert.match(screen, /createJobsAtomically/)
    assert.match(register, /coordinatorManaged: true/)
    assert.match(screen, /operatingBranch: branch\.value/)
    assert.match(screen, /Permanent numbers can then be allocated from the Service tab/)
    assert.match(screen, /Active Servicing/)
    assert.match(screen, /Setup Required/)
    assert.match(screen, />Hours<\/span>/)
    assert.match(screen, />Date<\/span>/)
    assert.match(screen, /Hours remaining \/ due date/)
    assert.match(screen, /status-\$\{row\.status\}/)
    assert.match(screen, /52-week planner/)
    assert.match(screen, /<ServiceWorkloadPlanner rows=\{rows\}/)
    assert.match(servicePlanner, /RollingWorkloadPlanner/)
    assert.match(servicePlanner, /title="52-week Service workload"/)
    assert.match(screen, /tab === 'setup-required'.*EQUIPMENT_SERVICING_STATUSES\.ACTIVE && row\.setupRequired/)
    assert.match(screen, /Not Active/)
    assert.match(screen, /Not Configured/)
    assert.match(screen, /<EquipmentDrawer/)
    assert.match(screen, /initialTab="maintenance"/)
    assert.match(screen, /maintenanceWorkspace=\{greenTreeMaintenanceToolsAllowed\}/)
    assert.match(screen, /GreenTreeMaintenanceHistoryPanel/)
    assert.match(screen, /serviceTypes=\{resolveMaintenanceConfiguration\(currentEditingEquipment\)\.activeServiceTypes\}/)
    assert.match(screen, /onApplyServiceBaseline=\{applyGreenTreeServiceBaseline\}/)
    assert.match(greenTreeHistory, /Use for \{label\} Service/)
    assert.match(greenTreeHistory, /serviceType === SERVICE_TYPES\.B \? 'B'/)
    assert.match(screen, /maintenanceSupplement=\{greenTreeMaintenanceToolsAllowed/)
    assert.match(equipmentDrawer, /equipment-maintenance-supplement sidecar/)
    assert.match(equipmentDrawer, /maintenanceSidecarsEnabled && <aside className="equipment-maintenance-baseline-sidecar"/)
    assert.match(equipmentDrawer, /maintenanceDefaultsAppliedRef/)
    assert.match(equipmentDrawer, /latestHourMeterReadingAppliedRef/)
    assert.match(equipmentDrawer, /currentHourMeter: String\(latestHourMeterReading\.hours\)/)
    assert.match(equipmentDrawer, /maintenanceDialogOpen && <EditDrawerFormDialog/)
    assert.doesNotMatch(equipmentDrawer, /maintenanceDialogOpen && !maintenanceSidecarsEnabled/)
    assert.match(equipmentDrawer, /Correct the hours below if that Job reading is wrong/)
    assert.match(equipmentDrawer, /<label>Hour Meter<input type="number"/)
    assert.match(equipmentDrawer, /maintenanceBaselineHourMeterPrefill = historicalHourMeterFallback/)
    assert.match(equipmentDrawer, /latest dated GreenTree reading/)
    assert.match(equipmentDrawer, /const currentHours = latestHourMeterReading\?\.hours \?\? 0/)
    assert.match(screen, /isServiceOperationsAdministrator\(getSignedInUserInfo\(activeAccount\)\)/)
    assert.match(screen, /useEquipmentJobHistory\(currentEditingEquipment\?\.gr_equipmentid\)/)
    assert.match(screen, /onClick=\{\(\) => openEquipment\(row\.equipment\)\}/)
    assert.doesNotMatch(screen, /navigate\(`\/equipment\?equipmentId=/)
})
