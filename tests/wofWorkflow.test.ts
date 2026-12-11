import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { JOB_STATUSES } from '../src/alpha/jobs/types/jobStatus.types.ts'
import { JOB_TYPES } from '../src/alpha/jobs/types/jobType.types.ts'
import {
    getJobCompletionKind,
    isHistoricalHourMeterReading,
    jobCompletionDateTime,
    runWofCompletion,
    validateCompletionHourMeter,
    validateHourMeterRecordedDate,
    validateJobCompletionDate,
    validateWofCompletionExpiry,
} from '../src/alpha/jobs/completion/jobCompletion.ts'
import {
    addCalendarYearsDateOnly,
    defaultWofExpiryDate,
    newZealandDateOnly,
} from '../src/alpha/shared/dates/dateOnly.ts'
import type { Equipment } from '../src/alpha/jobs/types/equipment.types.ts'
import { WOF_RESULTS, type WofInspection } from '../src/alpha/wof/types/wof.types.ts'
import {
    formatWofDateOnly,
    getWofJobCreationDisposition,
    getLatestWofInspection,
    getWofWorkflowStatus,
    normalizeWofDateOnly,
    verifyWofExpiryWithRetry,
    wofDatesMatch,
    wofCanCreateJob,
    wofNeedsAdministration,
} from '../src/alpha/wof/utils/wofRules.ts'
import { buildWofTableClipboard } from '../src/alpha/wof/utils/wofTableClipboard.ts'
import {
    buildRollingWofWeeks,
    weekIndexForDate,
    wofPlannerRegion,
} from '../src/alpha/wof/planning/wofWorkloadPlanner.ts'
import { OPERATING_BRANCHES } from '../src/alpha/jobs/types/operatingBranch.types.ts'

const equipment = {
    gr_equipmentid: 'equipment-1',
    gr_currentwofexpiry: '2026-07-01',
} as Equipment

test('hour-meter reading dates are valid past dates and own historical chronology', () => {
    assert.equal(validateHourMeterRecordedDate('2026-07-24', '2026-08-14'), '')
    assert.match(validateHourMeterRecordedDate('2026-02-30', '2026-08-14'), /valid/)
    assert.match(validateHourMeterRecordedDate('2026-08-15', '2026-08-14'), /future/)
    assert.equal(isHistoricalHourMeterReading('2026-07-24', '2026-08-01'), true)
    assert.equal(isHistoricalHourMeterReading('2026-08-01', '2026-08-01'), false)
    assert.equal(validateCompletionHourMeter('900', 1_000, '2026-07-24', '2026-08-01'), '')
})

test('every completion uses a visible valid Job completion date', () => {
    assert.equal(validateJobCompletionDate('2026-08-14', '2026-08-14'), '')
    assert.match(validateJobCompletionDate('2026-02-30', '2026-08-14'), /valid/)
    assert.match(validateJobCompletionDate('2026-08-15', '2026-08-14'), /future/)
    assert.equal(jobCompletionDateTime('2026-08-14'), '2026-08-14T00:00:00.000Z')
})

function inspection(overrides: Partial<WofInspection> = {}): WofInspection {
    return {
        gr_wofinspectionid: 'inspection-1',
        createdon: '2026-07-24T00:00:00Z',
        linkedJobId: 'job-1',
        equipmentId: equipment.gr_equipmentid,
        gr_name: 'WOF',
        gr_wofresult: WOF_RESULTS.PLANNED,
        gr_Job: {
            gr_jobid: 'job-1',
            createdon: '2026-07-24T00:00:00Z',
            gr_jobnumber: 'WOF-1',
            gr_status: JOB_STATUSES.UNALLOCATED,
            gr_jobtype: JOB_TYPES.WOF,
            gr_ordernumber: null,
            gr_description: 'WOF',
        },
        ...overrides,
    }
}

test('WOF workflow progresses from Job creation through scheduling and inspection completion', () => {
    const planned = inspection()
    assert.equal(getWofWorkflowStatus(equipment, planned, undefined), 'job-created')
    assert.equal(getWofWorkflowStatus(equipment, planned, {
        gr_jobscheduleoptionid: 'schedule-1',
        _gr_job_value: 'job-1',
        gr_scheduletype: 122830000,
        gr_scheduledate: '2026-07-25',
        gr_confirmed: true,
    }), 'scheduled')
    assert.equal(getWofWorkflowStatus(equipment, inspection({
        gr_Job: { ...planned.gr_Job!, gr_status: JOB_STATUSES.COMPLETE },
    }), undefined), 'inspection-complete')
})

test('a recorded result waits for expiry administration, then returns to monitoring', () => {
    const passed = inspection({
        gr_wofresult: WOF_RESULTS.PASSED,
        gr_inspectiondate: '2026-07-24',
        gr_newwofexpiry: '2027-07-01',
        gr_Job: { ...inspection().gr_Job!, gr_status: JOB_STATUSES.COMPLETE },
    })
    assert.equal(getWofWorkflowStatus(equipment, passed, undefined), 'ready-to-issue')
    assert.equal(getWofWorkflowStatus({ ...equipment, gr_currentwofexpiry: '2027-07-01' }, passed, undefined), 'current')
})

test('completed WOF with equivalent Dataverse expiry returns to Current', () => {
    const passed = inspection({
        gr_wofresult: WOF_RESULTS.PASSED,
        gr_inspectiondate: '2026-07-24T00:00:00Z',
        gr_newwofexpiry: '2027-07-01',
        gr_Job: { ...inspection().gr_Job!, gr_status: JOB_STATUSES.COMPLETE },
    })
    assert.equal(
        getWofWorkflowStatus({ ...equipment, gr_currentwofexpiry: '2027-07-01T00:00:00Z' }, passed, undefined),
        'current',
    )
})

test('Completion Review with fully administered inspection is Current', () => {
    const passed = inspection({
        gr_wofresult: WOF_RESULTS.PASSED,
        gr_inspectiondate: '2026-07-24',
        gr_newwofexpiry: '2027-07-01T00:00:00Z',
        gr_Job: { ...inspection().gr_Job!, gr_status: JOB_STATUSES.COMPLETION_REVIEW },
    })
    assert.equal(
        getWofWorkflowStatus({ ...equipment, gr_currentwofexpiry: '2027-07-01' }, passed, undefined),
        'current',
    )
})

test('completed inspection without a new expiry remains ready for administration', () => {
    const status = getWofWorkflowStatus(equipment, inspection({
        gr_wofresult: WOF_RESULTS.PASSED,
        gr_inspectiondate: '2026-07-24',
        gr_Job: { ...inspection().gr_Job!, gr_status: JOB_STATUSES.COMPLETE },
    }), undefined)
    assert.equal(status, 'ready-to-issue')
    assert.equal(wofNeedsAdministration(status), true)
})

test('expired WOF without a Job remains Expired', () => {
    assert.equal(getWofWorkflowStatus(equipment, undefined, undefined), 'expired')
})

test('fully administered WOF does not expose the expiry administration action', () => {
    assert.equal(wofNeedsAdministration('current'), false)
})

test('WOF workflow refresh reconciles the shared bounded register queries after linked mutations', () => {
    const source = readFileSync(
        new URL('../src/alpha/wof/hooks/useWof.ts', import.meta.url),
        'utf8',
    )
    assert.match(source, /useOperationalQuery<WofInspection\[\]>/)
    assert.match(source, /key: WOF_INSPECTIONS_QUERY_KEY/)
    assert.match(source, /staleTimeMs: WOF_REGISTER_STALE_TIME_MS/)
    assert.match(source, /cacheTimeMs: WOF_REGISTER_CACHE_TIME_MS/)
    assert.match(source, /const \[equipmentRows, inspectionRows\] = await Promise\.all/)
    assert.match(source, /fetchEquipment\(accessToken, \{ forceRefresh: forceEquipmentRefresh \}\)/)
    assert.match(source, /refetchInspections\(\)/)
    assert.match(source, /client\.fetchQuery\(/)
    assert.match(source, /wofScheduleOptionsQueryKey\(operationalIdFingerprint\(refreshedJobIds\)\)/)
    assert.match(source, /setEquipment\(equipmentRows\)/)
    assert.doesNotMatch(source, /setInspections/)
    assert.doesNotMatch(source, /setScheduleOptions/)
    assert.doesNotMatch(source, /fetchJobs\(accessToken\)/)
    assert.doesNotMatch(source, /fetchJobScheduleOptions\(accessToken\)/)
    assert.match(source, /jobType: JOB_TYPES\.WOF, status: JOB_STATUSES\.UNALLOCATED/)
    assert.doesNotMatch(source, /assignmentMode === 'internal' \? JOB_STATUSES\.ALLOCATED/)
})

test('WOF inspection history is continuation-safe and abortable', () => {
    const source = readFileSync(
        new URL('../src/alpha/wof/services/wofApi.ts', import.meta.url),
        'utf8',
    )
    assert.match(source, /fetchAllDataversePages<WofInspectionDataverseRow>/)
    assert.match(source, /fetchWofInspections\(token: string, signal\?: AbortSignal\)/)
    assert.match(source, /\{ cache: 'no-store'.*signal \}/)
    assert.match(source, /\$orderby=createdon desc/)
})

test('WOF editor-only collections are progressively loaded instead of blocking route startup', () => {
    const source = readFileSync(
        new URL('../src/alpha/wof/hooks/useWof.ts', import.meta.url),
        'utf8',
    )
    const initialLoad = source.slice(source.indexOf('const loadEquipmentRegister = useCallback'), source.indexOf('useEffect(() =>'))
    assert.doesNotMatch(initialLoad, /fetchTechnicianQualifications/)
    assert.doesNotMatch(initialLoad, /fetchWofProviders/)
    assert.doesNotMatch(initialLoad, /fetchCustomers/)
    assert.doesNotMatch(initialLoad, /fetchSites/)
    assert.match(source, /const loadWofEditorSupport = useCallback/)
    assert.match(source, /fetchEquipmentById\(await token\(\), equipmentId/)
    assert.match(source, /fetchEquipmentServicePlansForEquipment\(accessToken, \[record\.gr_equipmentid\]\)/)
})

test('WOF Jobs can be created for due soon and expired Equipment', () => {
    assert.equal(wofCanCreateJob('due-soon'), true)
    assert.equal(wofCanCreateJob('expired'), true)
    assert.equal(wofCanCreateJob('current'), false)
    assert.equal(wofCanCreateJob('job-created'), false)
})

test('due and expired WOFs build an email-ready rich and plain-text table', () => {
    const content = buildWofTableClipboard([
        {
            status: 'Expired',
            expiry: '12/09/2026',
            equipment: 'FN2337 · Still RCE25 · S/N C35442M00460',
            rego: 'RPJ430',
            customer: 'Godfrey & Hirst',
            site: '52 Ash Road',
            jobNumber: '146830',
        },
        {
            status: 'Due Soon',
            expiry: '30/09/2026',
            equipment: 'FN2400',
            rego: 'ABC123',
            customer: 'Example Customer',
            site: 'Workshop',
            jobNumber: 'No active Job',
        },
    ])

    assert.match(content.html, /<table/)
    assert.match(content.html, /Godfrey &amp; Hirst/)
    assert.match(content.html, /146830/)
    assert.match(content.plainText, /^Status\tWOF Expiry\tEquipment\tREGO\tCustomer\tSite\tJob Number/m)
    assert.match(content.plainText, /Expired\t12\/09\/2026.*\t146830/)
    assert.match(content.plainText, /Due Soon\t30\/09\/2026.*\tNo active Job/)
})

test('WOF Job retries repair only the missing Inspection link', () => {
    assert.equal(getWofJobCreationDisposition(false, false), 'create')
    assert.equal(getWofJobCreationDisposition(true, false), 'repair')
    assert.equal(getWofJobCreationDisposition(true, true), 'existing')
})

test('WOF Inspection snapshots normalize Dataverse timestamps to Date Only values', () => {
    assert.equal(normalizeWofDateOnly('2026-07-31T00:00:00Z'), '2026-07-31')
})

test('latest WOF inspection is selected by Dataverse created date', () => {
    const older = inspection({ gr_wofinspectionid: 'older', createdon: '2026-06-01T00:00:00Z' })
    const newer = inspection({ gr_wofinspectionid: 'newer', createdon: '2026-07-01T00:00:00Z' })
    assert.equal(getLatestWofInspection([older, newer], equipment.gr_equipmentid)?.gr_wofinspectionid, 'newer')
})

test('a separate non-WOF Job cannot claim the Equipment WOF cycle', () => {
    const validWof = inspection({ gr_wofinspectionid: 'valid-wof', createdon: '2026-06-01T00:00:00Z' })
    const separateJob = inspection({
        gr_wofinspectionid: 'incorrect-link',
        createdon: '2026-07-01T00:00:00Z',
        gr_Job: {
            ...inspection().gr_Job!,
            gr_jobid: 'separate-job',
            gr_jobnumber: '147257',
            gr_jobtype: JOB_TYPES.SERVICE,
        },
    })

    assert.equal(getLatestWofInspection([validWof, separateJob], equipment.gr_equipmentid)?.gr_wofinspectionid, 'valid-wof')
    assert.equal(getLatestWofInspection([separateJob], equipment.gr_equipmentid), undefined)
    assert.equal(getWofWorkflowStatus({ ...equipment, gr_currentwofexpiry: '2026-01-01' }, separateJob, undefined), 'expired')
})

test('WOF completion requires a valid new expiry', () => {
    assert.equal(getJobCompletionKind(JOB_TYPES.WOF), 'wof')
    assert.equal(
        validateWofCompletionExpiry('', '2026-07-01', '2026-07-24T10:00:00Z'),
        'Enter the new WOF expiry before completing this Job.',
    )
    assert.equal(
        validateWofCompletionExpiry('2026-02-30', '2026-01-01', '2026-01-24T10:00:00Z'),
        'Enter a valid new WOF expiry.',
    )
})

test('WOF completion expiry must advance the current expiry and cover completion', () => {
    assert.equal(validateWofCompletionExpiry('2026-07-01', '2026-07-01', '2026-06-24T10:00:00Z'), '')
    assert.equal(
        validateWofCompletionExpiry('2026-06-30', '2026-07-01', '2026-06-24T10:00:00Z'),
        'The new WOF expiry must be later than the current expiry.',
    )
    assert.equal(
        validateWofCompletionExpiry('2026-07-23', '2026-06-01', '2026-07-24T10:00:00Z'),
        'The new WOF expiry cannot be before today (24/07/2026).',
    )
    assert.equal(validateWofCompletionExpiry('2027-07-24', '2026-07-01', '2026-07-24T10:00:00Z'), '')
})

test('WOF completion compares against the New Zealand local completion date', () => {
    assert.equal(newZealandDateOnly('2026-06-11T12:30:00Z'), '2026-06-12')
    assert.equal(validateWofCompletionExpiry('2026-06-12', '2026-06-01', '2026-06-11T12:30:00Z'), '')
    assert.equal(
        validateWofCompletionExpiry('2026-06-11', '2026-06-01', '2026-06-11T12:30:00Z'),
        'The new WOF expiry cannot be before today (12/06/2026).',
    )
    assert.equal(validateWofCompletionExpiry('2026-06-13', '2026-06-01', '2026-06-11T12:30:00Z'), '')
})

test('WOF completion uses Pacific Auckland daylight saving rather than a fixed offset', () => {
    assert.equal(newZealandDateOnly('2026-01-01T10:30:00Z'), '2026-01-01')
    assert.equal(newZealandDateOnly('2026-01-01T11:30:00Z'), '2026-01-02')
    assert.equal(validateWofCompletionExpiry('2026-01-02', '2025-12-01', '2026-01-01T11:30:00Z'), '')
})

test('WOF completion defaults to NZ today plus one calendar year', () => {
    assert.equal(defaultWofExpiryDate(new Date('2026-07-24T12:30:00Z')), '2027-07-25')
    assert.equal(defaultWofExpiryDate(new Date('2026-03-01T00:00:00Z')), '2027-03-01')
})

test('calendar-year addition clamps leap day safely', () => {
    assert.equal(addCalendarYearsDateOnly('2024-02-29', 1), '2025-02-28')
    assert.equal(addCalendarYearsDateOnly('2024-02-29', 4), '2028-02-29')
})

test('non-WOF completion kinds remain unchanged', () => {
    assert.equal(getJobCompletionKind(JOB_TYPES.SERVICE), 'service')
    assert.equal(getJobCompletionKind(JOB_TYPES.BREAKDOWN), 'standard')
})

test('WOF expiry and hour meter are saved before the Job is completed', async () => {
    const operations: string[] = []
    await runWofCompletion(
        async () => { operations.push('expiry') },
        async () => { operations.push('hour meter') },
        async () => { operations.push('job') },
    )
    assert.deepEqual(operations, ['expiry', 'hour meter', 'job'])
})

test('failed WOF expiry update prevents Job completion', async () => {
    let completed = false
    await assert.rejects(() => runWofCompletion(
        async () => { throw new Error('expiry failed') },
        async () => undefined,
        async () => { completed = true },
    ), /expiry failed/)
    assert.equal(completed, false)
})

test('failed WOF hour-meter update prevents Job completion', async () => {
    let completed = false
    await assert.rejects(() => runWofCompletion(
        async () => undefined,
        async () => { throw new Error('hour meter failed') },
        async () => { completed = true },
    ), /hour meter failed/)
    assert.equal(completed, false)
})

test('WOF expiry comparison normalizes Dataverse and display date formats without timezone conversion', () => {
    assert.equal(wofDatesMatch('2027-07-25T00:00:00Z', '2027-07-25'), true)
    assert.equal(wofDatesMatch('25/07/2027', '2027-07-25T23:00:00-12:00'), true)
    assert.equal(formatWofDateOnly('2027-07-25T00:00:00Z'), '25/07/2027')
    assert.equal(wofDatesMatch('2027-07-24T23:00:00Z', '2027-07-25'), false)
})

test('WOF expiry verification retries a stale read and accepts the corrected value', async () => {
    let reads = 0
    await verifyWofExpiryWithRetry(async () => {
        reads += 1
        return reads === 1
            ? ['2026-07-25T00:00:00Z', '2026-07-25T00:00:00Z']
            : ['2027-07-25T00:00:00Z', '2027-07-25T00:00:00Z']
    }, '2027-07-25', 3, async () => undefined)
    assert.equal(reads, 2)
})

test('WOF expiry verification rejects a genuinely different saved date', async () => {
    await assert.rejects(
        () => verifyWofExpiryWithRetry(
            async () => ['2027-07-24T00:00:00Z', '2027-07-24T00:00:00Z'],
            '2027-07-25',
            2,
            async () => undefined,
        ),
        /did not confirm/,
    )
})

test('WOF Job drawer loads one focused Job and its bounded supporting records', () => {
    const drawer = readFileSync(new URL('../src/alpha/wof/components/WofJobDrawer.tsx', import.meta.url), 'utf8')
    const screen = readFileSync(new URL('../src/alpha/wof/WofScreen.tsx', import.meta.url), 'utf8')
    assert.match(drawer, /loadGlobalOperationalData:\s*false/)
    assert.match(drawer, /fetchJobForDrawer\(jobId, controller\.signal\)/)
    assert.match(drawer, /loadJobOfficeUpdatesForEditor\(jobId, controller\.signal\)/)
    assert.match(screen, /scheduleOptions=\{scheduleOptions\.filter/)
    assert.doesNotMatch(drawer, /const manager = useJobs\(\)/)
})

test('WOF Job creation always enters Service Coordination without row-level repair actions', () => {
    const screen = readFileSync(new URL('../src/alpha/wof/WofScreen.tsx', import.meta.url), 'utf8')
    const hook = readFileSync(new URL('../src/alpha/wof/hooks/useWof.ts', import.meta.url), 'utf8')
    const api = readFileSync(new URL('../src/alpha/wof/services/wofApi.ts', import.meta.url), 'utf8')

    assert.match(hook, /coordinatorManaged: true/)
    assert.match(hook, /createWofJobFromJobDrawer\(accessToken, equipmentRecord, \{[\s\S]*\.\.\.await serviceCoordinationFields\(accessToken\)/)
    assert.doesNotMatch(screen, /Add to Service Coordination/)
    assert.doesNotMatch(screen, /Not the WOF Job/)
    assert.doesNotMatch(api, /markWofJobAssociationIncorrect/)
    assert.doesNotMatch(api, /addWofJobToServiceCoordination/)
})

test('WOF workload planner creates a Monday-based rolling 52-week window', () => {
    const weeks = buildRollingWofWeeks('2026-12-11')
    assert.equal(weeks.length, 52)
    assert.equal(weeks[0].startDate, '2026-12-07')
    assert.equal(weeks[0].endDate, '2026-12-13')
    assert.equal(weekIndexForDate('2026-12-13', weeks[0].startDate), 0)
    assert.equal(weekIndexForDate('2026-12-14', weeks[0].startDate), 1)
})

test('WOF workload planner opens with the current week selected', () => {
    const planner = readFileSync(new URL('../src/alpha/shared/workload-planner/RollingWorkloadPlanner.tsx', import.meta.url), 'utf8')
    assert.match(planner, /const activeWeekIndex = selectedWeek \?\? 0/)
    assert.doesNotMatch(planner, /selectedWeek \?\? busiestWeek/)
})

test('WOF workload planner uses the shared rolling planner component', () => {
    const planner = readFileSync(new URL('../src/alpha/wof/components/WofWorkloadPlanner.tsx', import.meta.url), 'utf8')
    assert.match(planner, /RollingWorkloadPlanner/)
    assert.match(planner, /title="52-week WOF workload"/)
})

test('WOF workload planner uses the linked Job region before its Site estimate', () => {
    assert.deepEqual(wofPlannerRegion(OPERATING_BRANCHES.WAIKATO, 'Auckland'), { region: 'waikato', source: 'job' })
    assert.deepEqual(wofPlannerRegion(undefined, 'Havelock North, Hawke’s Bay'), { region: 'hastings', source: 'site-estimate' })
    assert.deepEqual(wofPlannerRegion(undefined, 'Ashburton 7700'), { region: 'christchurch', source: 'site-estimate' })
})
