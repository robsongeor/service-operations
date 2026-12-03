const test = require('node:test')
const assert = require('node:assert/strict')
const { prepareMeterApproval, syncApprovedMeter, validReadingDate, approvalReference } = require('../api/services/jobCardMeterApproval')
const { applyOfficeTransition } = require('../api/services/jobCardOfficeReview')
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const actor = { userId: id(9), displayName: 'Office Admin', email: 'office@example.invalid' }
const record = { reviewId: id(1), sourceJobId: id(2), equipmentId: id(3), hourMeter: 1250, hourMeterRecordedDate: '2026-10-01', currentHourMeter: 1200, status: 'pendingReview', officeStatus: 'pending', story: 'Original', officeActivitiesJson: '[]' }
const reference = approvalReference({ hours: record.hourMeter, recordedDate: record.hourMeterRecordedDate, reviewId: id(1), equipmentId: id(3) })
const originalFlag = process.env.JOB_CARD_METER_APPROVAL_ENABLED
test.beforeEach(() => { process.env.JOB_CARD_METER_APPROVAL_ENABLED = 'true' })
test.afterEach(() => { if (originalFlag == null) delete process.env.JOB_CARD_METER_APPROVAL_ENABLED; else process.env.JOB_CARD_METER_APPROVAL_ENABLED = originalFlag })
const approved = (values = {}) => {
    const submitted = { ...record, ...values }
    return { ...submitted, ...prepareMeterApproval(submitted, actor, '2026-10-02T00:00:00Z') }
}
const current = (extra = {}) => ({ gr_jobid: id(2), _gr_equipment_value: id(3), gr_status: 122830004, statecode: 0, gr_registrationvoid: false, '@odata.etag': 'W/"2"', gr_Equipment: { gr_currenthourmeter: 1200, gr_currenthourmeterrecordeddate: '2026-09-20' }, ...extra })
const options = (job, writes = []) => ({ record: approved(), origin: 'https://sample.crm.dynamics.com', authorization: 'Bearer sample', fetchImpl: async (url, request) => {
    if (request.method === 'PATCH') { writes.push({ url, request, body: JSON.parse(request.body) }); return new Response(null, { status: 204 }) }
    return Response.json(job)
} })
test('office completion automatically records a valid submitted meter and trusted processing actor', () => {
    const before = structuredClone(record)
    assert.throws(() => applyOfficeTransition(record, { action: 'completeGreenTreeProcessing' }, null), /reviewer access/)
    assert.throws(() => prepareMeterApproval({ ...record, hourMeterRecordedDate: '2026-02-30' }, actor, '2026-10-02T00:00:00Z'), /date/)
    assert.throws(() => prepareMeterApproval({ ...record, hourMeterRecordedDate: '2999-01-01' }, actor, '2026-10-02T00:00:00Z'), /date/)
    const result = applyOfficeTransition(record, { action: 'completeGreenTreeProcessing' }, actor)
    assert.equal(result.meterSyncStatus, 'pending')
    const processed = JSON.parse(result.meterApprovalJson)
    assert.equal(processed.approvedBy.userId, actor.userId)
    assert.equal(processed.hours, record.hourMeter)
    assert.equal(processed.recordedDate, record.hourMeterRecordedDate)
    assert.equal(result.hourMeter, record.hourMeter)
    assert.deepEqual(record, before)
    assert.equal(validReadingDate('2024-02-29', '2026-10-10'), true)
})
test('submitted anomalies require no separate office confirmation and a disabled backend performs no meter action', () => {
    assert.equal(JSON.parse(approved({ hourMeter: 1000 }).meterApprovalJson).hours, 1000)
    assert.deepEqual(prepareMeterApproval({ ...record, hourMeter: null }, actor, '2026-10-02T00:00:00Z'), {})
    process.env.JOB_CARD_METER_APPROVAL_ENABLED = 'false'
    assert.deepEqual(prepareMeterApproval(record, actor, '2026-10-02T00:00:00Z'), {})
})
test('sync writes only processed Job meter fields with ETag, never completion or maintenance fields', async () => {
    const writes = []
    assert.equal(await syncApprovedMeter(options(current(), writes)), 'applied')
    assert.deepEqual(writes[0].body, { gr_hourmeter: 1250, gr_hourmeterrecordeddate: '2026-10-01', gr_hourmeterreadingtype: 122830000, gr_hourmeterapprovalreference: reference })
    assert.equal(writes[0].request.headers['If-Match'], 'W/"2"')
    assert.equal(writes.length, 1)
})
test('retries are idempotent; historical cards cannot overwrite newer Job readings', async () => {
    const writes = []
    assert.equal(await syncApprovedMeter(options(current({ gr_hourmeter: 1250, gr_hourmeterreadingtype: 122830000, gr_hourmeterrecordeddate: '2026-10-01', gr_hourmeterapprovalreference: reference }), writes)), 'applied')
    assert.equal(await syncApprovedMeter(options(current({ gr_hourmeter: 1260, gr_hourmeterrecordeddate: '2026-10-02' }), writes)), 'superseded')
    assert.equal(writes.length, 0)
    await assert.rejects(syncApprovedMeter(options(current({ gr_hourmeter: 1250, gr_hourmeterreadingtype: 122830001, gr_hourmeterrecordeddate: '2026-10-01', gr_hourmeterapprovalreference: reference }), writes)), /has been edited/)
    assert.equal(writes.length, 0)
})
test('changed equipment, conflicting readings, completed Jobs, missing versions and conflicts cannot be silently overwritten', async () => {
    for (const extra of [{ _gr_equipment_value: id(4) }, { gr_hourmeter: 1240, gr_hourmeterrecordeddate: '2026-10-01' }, { gr_status: 122830003 }, { '@odata.etag': undefined }, { statecode: 1 }, { statecode: undefined }, { gr_registrationvoid: true }, { gr_status: undefined }]) {
        const writes = []
        await assert.rejects(syncApprovedMeter(options(current(extra), writes)))
        assert.equal(writes.length, 0)
    }
    const request = options(current())
    const fetchImpl = request.fetchImpl
    request.fetchImpl = (url, init) => init.method === 'PATCH' ? Promise.resolve(new Response(null, { status: 412 })) : fetchImpl(url, init)
    await assert.rejects(syncApprovedMeter(request), /changed during/)
})

test('processed meter evidence cannot be replayed for a different source Job or equipment', async () => {
    for (const changed of [{ sourceJobId: id(7) }, { equipmentId: id(8) }]) {
        const request = options(current())
        request.record = { ...request.record, ...changed }
        request.fetchImpl = () => { throw new Error('Must not make a Dataverse request') }
        await assert.rejects(syncApprovedMeter(request), /No valid office-processed/)
    }
    assert.ok(approvalReference({ reviewId: id(1), hours: 2147483647, recordedDate: '2026-10-01', equipmentId: id(3) }).length <= 100)
})
