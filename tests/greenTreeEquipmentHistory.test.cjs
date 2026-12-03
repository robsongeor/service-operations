const test = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const service = require('../api/services/greenTreeEquipmentHistoryService')

const userId = '00000000-0000-4000-8000-000000000001'
const xml = `<?xml version="1.0"?><JCJob>
  <Code>FN2479</Code><Name>Fleet Number 2479</Name>
  <SubJobs count="3">
    <JCJob><Code>140180</Code><Name>FN2479 - Changed belt</Name><CompleteDate>2025-12-23</CompleteDate><JCJobCard><ActualText>Changed belt. SMR 846 Hours.</ActualText></JCJobCard></JCJob>
    <JCJob><Code>143879</Code><Name>Camson. FN2479. Still FM-X17SE/P21912N94567 - Prep hoist for hire (Air NZ Cargo)</Name><CompleteDate>2026-05-22</CompleteDate><JCJobCard><ActualText>Carry out Service &amp; check. SMR 1,685 Hours.</ActualText></JCJobCard></JCJob>
    <JCJob><Code>146720</Code><Name>FN2479 - Replace tyres</Name><CompleteDate>2026-09-24</CompleteDate><JCJobCard><ActualText>Replace tyres. No reading supplied.</ActualText></JCJobCard></JCJob>
  </SubJobs>
</JCJob>`

function configure(t) {
    const previous = { ...process.env }
    t.after(() => {
        for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key]
        Object.assign(process.env, previous)
    })
    process.env.DATAVERSE_URL = 'https://example.crm.dynamics.com'
    process.env.LIFTTRUCKS_API_ORIGIN = 'https://webview.example.test'
    process.env.LIFTTRUCKS_API_USERNAME = 'server-user'
    process.env.LIFTTRUCKS_API_PASSWORD = 'server-password'
    process.env.LIFTTRUCKS_API_KEY = 'server-key'
}

function request(query = { equipmentCode: 'FN2479' }) {
    return { method: 'GET', headers: { authorization: 'Bearer delegated-token' }, query }
}

test('browser forwards the Dataverse token through the reserved-header-safe channel', () => {
    const client = readFileSync(require.resolve('../src/alpha/servicing/greenTreeEquipmentHistoryApi.ts'), 'utf8')
    assert.match(client, /'X-Dataverse-Authorization': `Bearer \$\{accessToken\}`/)
    assert.doesNotMatch(client, /\n\s*Authorization: `Bearer \$\{accessToken\}`/)
})

test('parses nested Equipment subjobs into date, story and exact SMR only', () => {
    const result = service._test.parseGreenTreeEquipmentHistory(xml, 'FN2479')
    assert.equal(result.equipmentCode, 'FN2479')
    assert.deepEqual(result.jobs.map((job) => job.jobNumber), ['146720', '143879', '140180'])
    assert.deepEqual(result.jobs[1], {
        jobNumber: '143879',
        name: 'Camson. FN2479. Still FM-X17SE/P21912N94567 - Prep hoist for hire (Air NZ Cargo)',
        date: '2026-05-22',
        story: 'Carry out Service & check. SMR 1,685 Hours.',
        smr: 1685,
        smrStatus: 'exact',
    })
    assert.equal(result.jobs[0].smr, null)
    assert.equal(result.jobs[0].smrStatus, 'missing')
})

test('classifies decimal or conflicting SMR evidence as ambiguous', () => {
    assert.deepEqual(service._test.extractSmr('SMR 12.5 hours'), { smr: null, smrStatus: 'ambiguous' })
    assert.deepEqual(service._test.extractSmr('SMR 100 hours then SMR 101 hours'), { smr: null, smrStatus: 'ambiguous' })
})

test('requires the private owner before any GreenTree request', async (t) => {
    configure(t)
    let calls = 0
    const result = await service.handleGreenTreeEquipmentHistory(request(), async () => {
        calls += 1
        if (calls === 1) return Response.json({ UserId: userId })
        return Response.json({ systemuserid: userId, internalemailaddress: 'other@liftrucks.co.nz' })
    })
    assert.equal(result.status, 403)
    assert.equal(calls, 2)
})

test('owner lookup keeps credentials server-side and returns normalized baseline evidence', async (t) => {
    configure(t)
    const calls = []
    const result = await service.handleGreenTreeEquipmentHistory(request(), async (url, options = {}) => {
        calls.push({ url: String(url), options })
        if (calls.length === 1) return Response.json({ UserId: userId })
        if (calls.length === 2) return Response.json({
            systemuserid: userId,
            fullname: 'George Robson',
            internalemailaddress: 'georger@liftrucks.co.nz',
        })
        return new Response(xml, { status: 200, headers: { 'content-type': 'application/xml' } })
    })
    assert.equal(result.status, 200)
    assert.equal(calls.length, 3)
    const upstream = new URL(calls[2].url)
    assert.equal(upstream.pathname, '/api/01/JCJob/FN2479')
    assert.equal(upstream.searchParams.get('includeSubJobs'), 'true')
    assert.equal(upstream.searchParams.get('ApiKey'), 'server-key')
    assert.match(calls[2].options.headers.Authorization, /^Basic /)
    const body = JSON.parse(result.body)
    assert.equal(body.jobs.length, 3)
    assert.equal(JSON.stringify(body).includes('server-key'), false)
    assert.deepEqual(Object.keys(body.jobs[0]), ['jobNumber', 'name', 'date', 'story', 'smr', 'smrStatus'])
})

test('missing server credentials fail closed after owner authentication', async (t) => {
    configure(t)
    delete process.env.LIFTTRUCKS_API_KEY
    let calls = 0
    const result = await service.handleGreenTreeEquipmentHistory(request(), async () => {
        calls += 1
        if (calls === 1) return Response.json({ UserId: userId })
        return Response.json({ systemuserid: userId, internalemailaddress: 'georger@liftrucks.co.nz' })
    })
    assert.equal(result.status, 503)
    assert.equal(calls, 2)
})
