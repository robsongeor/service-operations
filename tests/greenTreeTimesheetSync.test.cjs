const test = require('node:test')
const assert = require('node:assert/strict')

const timesheets = require('../api/services/greenTreeTimesheets')
const dataverse = require('../api/services/greenTreeTimesheetDataverse')
const checkpoint = require('../api/services/greenTreeTimesheetCheckpoint')
const sync = require('../api/services/greenTreeTimesheetSync')
const endpoint = require('../api/greentreetimesheetsync/index')._test

const originalEnvironment = {
    LIFTTRUCKS_API_USERNAME: process.env.LIFTTRUCKS_API_USERNAME,
    LIFTTRUCKS_API_PASSWORD: process.env.LIFTTRUCKS_API_PASSWORD,
    LIFTTRUCKS_API_KEY: process.env.LIFTTRUCKS_API_KEY,
    GREENTREE_TIMESHEET_SYNC_ENABLED: process.env.GREENTREE_TIMESHEET_SYNC_ENABLED,
    GREENTREE_SYNC_SECRET: process.env.GREENTREE_SYNC_SECRET,
    DATAVERSE_URL: process.env.DATAVERSE_URL,
}

test.after(() => Object.entries(originalEnvironment).forEach(([key, value]) => {
    if (value == null) delete process.env[key]
    else process.env[key] = value
}))

const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<JCTimesheets collection="true" count="1"><JCTimesheet>
<Edition>4</Edition><OidString>3361.86</OidString><WeekEndingDate>2026-10-25</WeekEndingDate>
<Employee>ANDREWS</Employee><ModifiedTimeStamp>2026-10-24T14:04:17</ModifiedTimeStamp>
<LineItems collection="true" count="2">
<JCCostLineItem><OidString>10.1</OidString><Edition>2</Edition><ActivityCode>LABSER</ActivityCode><WorkCentre>SERV</WorkCentre><Job>148560</Job><Quantity>2.5000</Quantity><StandardText>Service &amp; repair</StandardText><TimeLineDate>2026-10-21</TimeLineDate></JCCostLineItem>
<JCCostLineItem><OidString>10.2</OidString><ActivityCode>LAB</ActivityCode><WorkCentre>LAB</WorkCentre><Job>148561</Job><Quantity>0</Quantity><TimeLineDate>2026-10-22</TimeLineDate></JCCostLineItem>
</LineItems></JCTimesheet></JCTimesheets>`

test('GreenTree timesheet XML becomes normalized positive-hour lines', () => {
    const rows = timesheets.parseGreenTreeTimesheetsXml(sampleXml)
    assert.equal(rows.length, 1)
    assert.deepEqual(rows[0], {
        employeeCode: 'ANDREWS', timesheetOid: '3361.86', weekEndingDate: '2026-10-25',
        modifiedTimeStamp: '2026-10-24T14:04:17', timesheetEdition: 4,
        lines: [{
            sourceKey: timesheets._test.sourceKey('ANDREWS', '3361.86', '10.1'),
            lineOid: '10.1', jobNumber: '148560', workDate: '2026-10-21', hours: 2.5,
            activityCode: 'LABSER', workCentre: 'SERV', standardText: 'Service & repair', lineEdition: 2,
        }],
    })
})

test('GreenTree timesheet fetch paginates by employee and deduplicates timesheet OIDs', async () => {
    process.env.LIFTTRUCKS_API_USERNAME = 'user'
    process.env.LIFTTRUCKS_API_PASSWORD = 'password'
    process.env.LIFTTRUCKS_API_KEY = 'key'
    const urls = []
    const responseFor = (oid) => sampleXml.replace('3361.86', oid)
    const result = await timesheets.fetchGreenTreeTimesheetsModifiedSince('ANDREWS', '2026-10-20T00:00:00', {
        pageSize: 1,
        maxPages: 3,
        fetchImpl: async (url) => {
            urls.push(String(url))
            return new Response(urls.length === 1 ? responseFor('first') : urls.length === 2 ? responseFor('second') : '<JCTimesheets collection="true" count="0"></JCTimesheets>', { status: 200 })
        },
    })
    assert.equal(result.length, 2)
    assert.match(urls[0], /JCTimesheet\/ANDREWS/)
    assert.match(urls[0], /modifiedSince=2026-10-20T00%3A00%3A00/)
    assert.match(urls[1], /page=2/)
})

test('per-technician checkpoint starts at 20 October and overlaps later runs', async () => {
    const entities = new Map()
    let version = 0
    const table = {
        createTable: async () => undefined,
        getEntity: async (partitionKey, rowKey) => {
            const value = entities.get(`${partitionKey}:${rowKey}`)
            if (!value) throw Object.assign(new Error('missing'), { statusCode: 404 })
            return value
        },
        createEntity: async (entity) => { const saved = { ...entity, etag: `W/"${++version}"` }; entities.set(`${entity.partitionKey}:${entity.rowKey}`, saved); return { etag: saved.etag } },
        updateEntity: async (entity) => { const saved = { ...entity, etag: `W/"${++version}"` }; entities.set(`${entity.partitionKey}:${entity.rowKey}`, saved); return { etag: saved.etag } },
    }
    const store = new checkpoint.AzureGreenTreeTimesheetCheckpointStore(table)
    const first = await store.begin('ANDREWS', Date.parse('2026-12-11T00:00:00Z'))
    assert.equal(first.modifiedSince, '2026-10-19T11:00:00.000Z')
    await store.complete(first)
    const second = await store.begin('ANDREWS', Date.parse('2026-12-11T01:00:00Z'))
    assert.equal(second.modifiedSince, '2026-12-10T23:55:00.000Z')
})

test('Dataverse apply replaces one modified timesheet and updates the job summary', async () => {
    const requests = []
    const newKey = timesheets._test.sourceKey('ANDREWS', '3361.86', '10.1')
    const fetchImpl = async (url, options = {}) => {
        const parsed = new URL(String(url))
        const multipart = String(options.headers?.['Content-Type'] || '').startsWith('multipart/mixed')
        requests.push({ url: parsed.toString(), method: options.method || 'GET', body: options.body ? multipart ? options.body : JSON.parse(options.body) : null })
        if ((options.method || 'GET') === 'GET' && parsed.pathname.endsWith('/gr_greentreetimesheetlines')) {
            const filter = parsed.searchParams.get('$filter') || ''
            if (filter.includes('gr_timesheetoid')) return Response.json({ value: [{ gr_greentreetimesheetlineid: '11111111-1111-1111-1111-111111111111', gr_sourcekey: 'old', gr_jobnumber: '148559', statecode: 0 }] })
            return Response.json({ value: [{ gr_jobnumber: '148560', gr_workdate: '2026-10-21', gr_hours: 2.5, gr_sourcemodifiedtimestamp: '2026-10-24T14:04:17' }] })
        }
        return new Response(null, { status: 204 })
    }
    const parsed = timesheets.parseGreenTreeTimesheetsXml(sampleXml)
    const result = await dataverse.applyGreenTreeTimesheets({
        origin: 'https://example.crm.dynamics.com', authorization: 'Bearer token',
        staff: { staffId: '22222222-2222-2222-2222-222222222222', displayName: 'Mark Andrews', employeeCode: 'ANDREWS' },
        timesheets: parsed, synchronizedOn: '2026-12-11T00:00:00.000Z', fetchImpl,
    })
    assert.equal(result.upsertedLines, 1)
    assert.equal(result.deactivatedLines, 1)
    assert.equal(result.summaries.length, 2)
    const batchBodies = requests.filter((request) => request.url.endsWith('/$batch')).map((request) => request.body).join('\n')
    assert.match(batchBodies, new RegExp(`gr_sourcekey='${newKey}'`))
    assert.match(batchBodies, /"gr_hours":2\.5/)
    assert.match(batchBodies, /11111111-1111-1111-1111-111111111111/)
    assert.match(batchBodies, /"gr_jobnumber":"148560"/)
    assert.match(batchBodies, /"gr_totalhours":2\.5/)
    assert.match(batchBodies, /"gr_latestsourcemodifiedtimestamp":"2026-10-24T14:04:17"/)
    assert.match(batchBodies, /"gr_jobnumber":"148559"/)
    assert.match(batchBodies, /"gr_haslabour":false/)
})

test('synchronization keeps technician failures separate and advances successful checkpoints', async () => {
    const completed = []
    const failed = []
    const result = await sync.synchronizeGreenTreeTimesheets({
        dataverseOrigin: 'https://example.crm.dynamics.com', authorization: 'Bearer token', concurrency: 2,
        checkpointStore: {
            begin: async (employeeCode) => ({ employeeCode, modifiedSince: '2026-10-19T11:00:00.000Z', checkedThrough: '2026-12-11T00:00:00.000Z', rowKey: employeeCode, etag: 'etag' }),
            complete: async (run) => completed.push(run.employeeCode),
            fail: async (run) => failed.push(run.employeeCode),
        },
        loadStaff: async () => [
            { staffId: '1', displayName: 'One', employeeCode: 'ONE' },
            { staffId: '2', displayName: 'Two', employeeCode: 'TWO' },
        ],
        fetchTimesheets: async (employeeCode) => { if (employeeCode === 'TWO') throw new Error('upstream unavailable'); return [] },
        applyTimesheets: async () => ({ timesheets: 0, upsertedLines: 0, deactivatedLines: 0, summaries: [] }),
    })
    assert.equal(result.succeeded, 1)
    assert.equal(result.failed, 1)
    assert.deepEqual(completed, ['ONE'])
    assert.deepEqual(failed, ['TWO'])
})

test('scheduled endpoint is feature flagged and secret authenticated', async () => {
    process.env.DATAVERSE_URL = 'https://example.crm.dynamics.com'
    process.env.GREENTREE_SYNC_SECRET = 'secret'
    process.env.GREENTREE_TIMESHEET_SYNC_ENABLED = 'true'
    const context = {}
    await endpoint.handler(context, { method: 'POST', headers: { 'x-greentree-sync-secret': 'secret' }, body: { mode: 'scheduled' } }, {
        getToken: async () => 'token',
        synchronize: async () => ({ staff: 1, succeeded: 1, failed: 0, skipped: 0, timesheets: 2, upsertedLines: 3, deactivatedLines: 0, summaries: 1, results: [] }),
    })
    assert.equal(context.res.status, 200)
    assert.equal(JSON.parse(context.res.body).upsertedLines, 3)
})
