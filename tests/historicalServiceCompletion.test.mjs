import assert from 'node:assert/strict'
import test from 'node:test'
import { ACTUAL_READING_TYPE, approvalReference, assessHistoricalServiceCompletion, summarizeLabour } from '../scripts/lib/historicalServiceCompletion.mjs'

function job(overrides = {}) {
    return {
        gr_jobid: 'job-1', gr_jobnumber: '148360', createdon: '2026-11-27T00:00:00Z', statecode: 0,
        gr_registrationvoid: false, gr_jobtype: 122830001, gr_servicetype: 122830000, gr_status: 122830001,
        gr_completeddate: null, _gr_equipment_value: 'equipment-1', gr_greentreestatus: 'closed',
        gr_hourmeter: 4180, gr_hourmeterrecordeddate: '2026-12-07', gr_hourmeterreadingtype: ACTUAL_READING_TYPE,
        gr_hourmeterapprovalreference: approvalReference('148360', 4180, '2026-12-07'), '@odata.etag': 'W/"1"',
        ...overrides,
    }
}

const greenTree = { status: 'found', classification: 'exact-smr', reading: 4180, completeDate: '2026-12-07' }
const labour = { firstWorkDate: '2026-11-27', latestWorkDate: '2026-11-27', rows: 1, totalHours: 4 }

test('historical service completion uses the actual latest labour date instead of the administrative close date', () => {
    const result = assessHistoricalServiceCompletion({ job: job(), labour, greenTree, today: '2026-12-18' })
    assert.equal(result.eligible, true)
    assert.equal(result.proposedCompletedDate, '2026-11-27')
    assert.equal(result.proposedMeterDate, '2026-11-27')
    assert.equal(result.proposedApprovalReference, approvalReference('148360', 4180, '2026-11-27'))
})

test('historical completion blocks Checkovers, missing labour and mismatched SMR evidence', () => {
    assert.equal(assessHistoricalServiceCompletion({ job: job({ gr_servicetype: 122830004 }), labour, greenTree }).reasonCode, 'not-a-b-c-service')
    assert.equal(assessHistoricalServiceCompletion({ job: job(), labour: {}, greenTree }).reasonCode, 'no-positive-labour-date')
    assert.equal(assessHistoricalServiceCompletion({ job: job(), labour, greenTree: { ...greenTree, reading: 4181 } }).reasonCode, 'greentree-smr-mismatch')
})

test('historical completion blocks stale provenance, future work and already-complete Jobs', () => {
    assert.equal(assessHistoricalServiceCompletion({ job: job({ gr_hourmeterapprovalreference: 'wrong' }), labour, greenTree }).reasonCode, 'unverified-meter-provenance')
    assert.equal(assessHistoricalServiceCompletion({ job: job(), labour: { ...labour, latestWorkDate: '2026-12-19' }, greenTree, today: '2026-12-18' }).reasonCode, 'future-work-date')
    assert.equal(assessHistoricalServiceCompletion({ job: job({ gr_status: 122830003 }), labour, greenTree }).reasonCode, 'already-complete')
})

test('labour summary combines technicians and selects the actual latest work date', () => {
    const result = summarizeLabour([
        { gr_jobnumber: '148360', statecode: 0, gr_haslabour: true, gr_totalhours: 2.5, gr_firstworkdate: '2026-11-26', gr_latestworkdate: '2026-11-27' },
        { gr_jobnumber: '148360', statecode: 0, gr_haslabour: true, gr_totalhours: 1.5, gr_firstworkdate: '2026-11-27', gr_latestworkdate: '2026-11-27' },
        { gr_jobnumber: '148361', statecode: 0, gr_haslabour: true, gr_totalhours: 10, gr_firstworkdate: '2026-12-01', gr_latestworkdate: '2026-12-01' },
    ], '148360')
    assert.deepEqual(result, { rows: 2, totalHours: 4, firstWorkDate: '2026-11-26', latestWorkDate: '2026-11-27' })
})
