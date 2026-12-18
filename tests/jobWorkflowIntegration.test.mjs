import assert from 'node:assert/strict'
import test from 'node:test'
import { createServer } from 'vite'

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const job = {
    gr_jobid: id(1), '@odata.etag': 'W/"10"', gr_jobnumber: '900001', createdon: '2026-10-06T00:00:00Z',
    gr_description: 'Sample work', gr_status: 122830000, gr_jobtype: 122830000,
    gr_Mechanic: { gr_mechanicid: id(2), gr_name: 'Sample Technician', gr_email: 'tech@example.invalid' },
    gr_Site: { gr_siteid: id(3), gr_name: 'Sample Site', gr_address: 'Sample address', gr_Customer: { gr_customerid: id(4), gr_name: 'Sample Customer' } },
}
const draft = { recipientEmail: 'tech@example.invalid', subject: 'Job details', technicianComments: 'Safe note' }
const originalWindow = globalThis.window
const originalFetch = globalThis.fetch
let server, queuePrimaryJobDispatch, fetchUnifiedJobsPage, unifiedJobsServerFilter
let buildJobCreatePayload, createJob, createJobsAtomically, allocateJobNumbers, markJobAllocatedAfterConfirmedDelivery, allocateSiteCheckJobNumbers, clearSiteCheckJobNumber, deleteSiteCheckOccurrence, updateWof

test.before(async () => {
    globalThis.window = { location: { hostname: 'app.example.invalid', origin: 'https://app.example.invalid' }, setTimeout, dispatchEvent() {} }
    server = await createServer({ configFile: false, envDir: false, define: {
        'import.meta.env.VITE_UNIFIED_JOB_WORKFLOW_ENABLED': '"true"',
        'import.meta.env.VITE_DATAVERSE_URL': '"https://dataverse.example.invalid"',
    }, server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom' })
    queuePrimaryJobDispatch = (await server.ssrLoadModule('/src/alpha/jobs/services/primaryJobEmailWorkflow.ts')).queuePrimaryJobDispatch
    ;({ fetchUnifiedJobsPage, unifiedJobsServerFilter, buildJobCreatePayload, createJob, createJobsAtomically, allocateJobNumbers, markJobAllocatedAfterConfirmedDelivery } = await server.ssrLoadModule('/src/alpha/jobs/services/jobsApi.ts'))
    ;({ allocateSiteCheckJobNumbers, clearSiteCheckJobNumber, deleteSiteCheckOccurrence } = await server.ssrLoadModule('/src/alpha/site-checks/services/siteChecksApi.ts'))
    ;({ updateWof } = await server.ssrLoadModule('/src/alpha/wof/services/wofApi.ts'))
})
test.after(async () => { globalThis.window = originalWindow; globalThis.fetch = originalFetch; await server?.close() })

test('gated Admin dispatch queues only through the guarded Custom API', async () => {
    const requests = []
    let actionCalls = 0
    globalThis.fetch = async (url, options) => {
        requests.push({ url: String(url), method: options?.method ?? 'GET', body: options?.body && JSON.parse(String(options.body)) })
        if (String(url).includes('/gr_jobs(')) return Response.json(job)
        if (String(url).endsWith('/gr_QueueInitialJobDispatch')) return Response.json({ DispatchId: id(9), WasReplay: actionCalls++ > 0 })
        if (String(url).includes('/gr_emaildispatchs(')) return Response.json({ gr_emailsent: true })
        throw new Error(`Unexpected request ${url}`)
    }
    const attempt = { requestId: id(9) }
    const queued = await queuePrimaryJobDispatch('token', job, draft, { hostname: 'app.example.invalid', assignedRecipientOnly: true, verifyCurrentJob: true, dispatchAttempt: attempt })
    const action = requests.find((request) => request.url.endsWith('/gr_QueueInitialJobDispatch'))
    assert.equal(action.body.RequestId, id(9))
    assert.equal(action.body.RecipientEmail, 'tech@example.invalid')
    assert.match(action.body.Body, /Safe note/)
    assert.equal(requests.some((request) => request.method === 'POST' && request.url.endsWith('/gr_emaildispatchs')), false)
    await queued.confirmDelivery()
    assert.equal(actionCalls, 2)
    assert.equal(requests.some((request) => request.method === 'PATCH'), false)
})

test('uncertain guarded dispatch retry reuses the same request and rendered body', async () => {
    const bodies = []
    let actionCalls = 0
    globalThis.fetch = async (url, options) => {
        if (String(url).includes('/gr_jobs(')) return Response.json(job)
        if (String(url).endsWith('/gr_QueueInitialJobDispatch')) {
            bodies.push(String(options.body)); actionCalls++
            if (actionCalls === 1) throw new Error('Connection lost after commit')
            return Response.json({ DispatchId: id(10), WasReplay: true })
        }
        throw new Error(`Unexpected request ${url}`)
    }
    const attempt = { requestId: id(10) }
    await assert.rejects(() => queuePrimaryJobDispatch('token', job, draft, { hostname: 'app.example.invalid', assignedRecipientOnly: true, verifyCurrentJob: true, dispatchAttempt: attempt }), /could not be confirmed/i)
    await queuePrimaryJobDispatch('token', job, draft, { hostname: 'app.example.invalid', assignedRecipientOnly: true, verifyCurrentJob: true, dispatchAttempt: attempt })
    assert.equal(bodies.length, 2)
    assert.equal(bodies[0], bodies[1])
})

test('confirmed delivery moves Staging, including the legacy value, to Allocated', async () => {
    const patches = []
    globalThis.fetch = async (url, options = {}) => {
        if ((options.method || 'GET') === 'GET') return Response.json({ gr_jobid: id(1), gr_status: 122830001, '@odata.etag': 'W/"11"' })
        patches.push({ url: String(url), options })
        return new Response(null, { status: 204 })
    }
    assert.equal(await markJobAllocatedAfterConfirmedDelivery('token', id(1)), true)
    assert.equal(patches.length, 1)
    assert.equal(patches[0].options.headers['If-Match'], 'W/"11"')
    assert.deepEqual(JSON.parse(String(patches[0].options.body)), { gr_status: 122830000 })

    globalThis.fetch = async (url, options = {}) => {
        if ((options.method || 'GET') === 'GET') return Response.json({ gr_jobid: id(1), gr_status: 122830005, '@odata.etag': 'W/"12"' })
        patches.push({ url: String(url), options })
        return new Response(null, { status: 204 })
    }
    assert.equal(await markJobAllocatedAfterConfirmedDelivery('token', id(1)), true)
    assert.equal(patches.length, 2)

    globalThis.fetch = async () => Response.json({ gr_jobid: id(1), gr_status: 122830002, '@odata.etag': 'W/"13"' })
    assert.equal(await markJobAllocatedAfterConfirmedDelivery('token', id(1)), false)
})

test('a confirmed Admin email status failure replays the guarded request without queuing another email', async () => {
    const stagedJob = { ...job, gr_status: 122830001 }
    let dispatchCalls = 0
    globalThis.fetch = async (url, options = {}) => {
        const method = options.method || 'GET'
        if (String(url).endsWith('/gr_QueueInitialJobDispatch')) {
            dispatchCalls += 1
            if (dispatchCalls === 2) return new Response(null, { status: 500 })
            return Response.json({ DispatchId: id(11), WasReplay: dispatchCalls > 1 })
        }
        if (String(url).includes('/gr_emaildispatchs(')) return Response.json({ gr_emailsent: true })
        if (String(url).includes('/gr_jobs(') && method === 'GET') return Response.json(stagedJob)
        throw new Error(`Unexpected request ${url}`)
    }
    const attempt = { requestId: id(11) }
    const queued = await queuePrimaryJobDispatch('token', stagedJob, draft, {
        hostname: 'app.example.invalid', assignedRecipientOnly: true, verifyCurrentJob: true,
        dispatchAttempt: attempt,
    })
    await assert.rejects(queued.confirmDelivery(), (error) => {
        assert.equal(error.name, 'ConfirmedDeliveryStatusError')
        assert.match(error.message, /Retry status update/)
        assert.match(error.message, /do not resend/)
        return true
    })
    const retried = await queuePrimaryJobDispatch('token', stagedJob, draft, {
        hostname: 'app.example.invalid', assignedRecipientOnly: true, verifyCurrentJob: true,
        dispatchAttempt: attempt,
    })
    await retried.confirmDelivery()
    assert.equal(dispatchCalls, 4)
})

test('production unified worklist is server-filtered, bounded and explicitly paged', async () => {
    const requests = []
    const next = 'https://dataverse.example.invalid/api/data/v9.2/gr_jobs?$skiptoken=page-2'
    globalThis.fetch = async (url, options) => {
        requests.push({ url: String(url), headers: options?.headers })
        return Response.json(requests.length === 1 ? { value: [job], '@odata.nextLink': next } : { value: [] })
    }
    const first = await fetchUnifiedJobsPage('token', 'operational')
    assert.equal(first.records[0].gr_jobid, job.gr_jobid)
    assert.equal(first.next, next)
    const initial = new URL(requests[0].url)
    assert.equal(initial.pathname, '/api/data/v9.2/gr_jobs')
    assert.equal(initial.searchParams.get('$filter'), "(gr_registrationvoid ne true) and gr_coordinatormanaged eq true and (gr_greentreestatus eq null or (gr_greentreestatus ne 'closed' and gr_greentreestatus ne 'finalised'))")
    assert.match(initial.searchParams.get('$select'), /gr_coordinatormanaged/)
    assert.equal(requests[0].headers.Prefer, 'odata.maxpagesize=100')
    await fetchUnifiedJobsPage('token', 'operational', first.next)
    assert.equal(requests[1].url, next)
})

test('production worklist filters preserve tab meaning and reject untrusted paging', async () => {
    const activeGreenTree = "gr_coordinatormanaged eq true and (gr_greentreestatus eq null or (gr_greentreestatus ne 'closed' and gr_greentreestatus ne 'finalised'))"
    assert.equal(unifiedJobsServerFilter('all'), activeGreenTree)
    assert.match(unifiedJobsServerFilter('priority'), /gr_status eq 122830001 or gr_status eq 122830005 or gr_status eq 122830000 or gr_status eq 122830002/)
    assert.match(unifiedJobsServerFilter('priority'), /gr_jobnumber eq null/)
    for (const scope of ['priority', 'deferred', 'recent-complete', 'complete-archive', 'staging', 'unnumbered', 122830004]) {
        assert.match(unifiedJobsServerFilter(scope, new Date('2026-10-07T00:00:00Z')), /gr_greentreestatus eq null/)
        assert.match(unifiedJobsServerFilter(scope, new Date('2026-10-07T00:00:00Z')), /gr_greentreestatus ne 'closed'/)
        assert.match(unifiedJobsServerFilter(scope, new Date('2026-10-07T00:00:00Z')), /gr_greentreestatus ne 'finalised'/)
        assert.match(unifiedJobsServerFilter(scope, new Date('2026-10-07T00:00:00Z')), /gr_coordinatormanaged eq true/)
    }
    assert.match(unifiedJobsServerFilter('deferred'), /gr_status eq 122830004 and gr_registrationvoid ne true/)
    assert.match(unifiedJobsServerFilter('recent-complete', new Date('2026-10-07T00:00:00Z')), /gr_status eq 122830003 and gr_completeddate ge 2026-07-09 and gr_registrationvoid ne true/)
    assert.match(unifiedJobsServerFilter('complete-archive'), /gr_status eq 122830003 and gr_registrationvoid ne true/)
    assert.match(unifiedJobsServerFilter('staging'), /gr_jobnumber eq null and gr_registrationvoid ne true/)
    assert.match(unifiedJobsServerFilter('unnumbered'), /gr_jobnumber eq null and gr_registrationvoid ne true/)
    assert.match(unifiedJobsServerFilter(122830004), /gr_jobtype eq 122830004 and gr_registrationvoid ne true/)
    const exceptions = unifiedJobsServerFilter('workflow-exceptions', new Date('2026-10-07T00:00:00Z'), 122830003)
    assert.match(exceptions, /gr_status ne 122830003/)
    assert.match(exceptions, /gr_greentreestatus eq 'closed' or gr_greentreestatus eq 'finalised'/)
    assert.match(exceptions, /gr_coordinatormanaged eq true/)
    assert.match(exceptions, /gr_operatingbranch eq 122830003/)
    assert.doesNotMatch(exceptions, /gr_greentreestatus eq null/)
    assert.equal(
        unifiedJobsServerFilter('operational', new Date('2026-10-07T00:00:00Z'), 122830003),
        "((gr_registrationvoid ne true) and gr_coordinatormanaged eq true and (gr_greentreestatus eq null or (gr_greentreestatus ne 'closed' and gr_greentreestatus ne 'finalised'))) and gr_operatingbranch eq 122830003",
    )
    assert.throws(() => unifiedJobsServerFilter('all', new Date(), 99), /operating branch is invalid/i)
    globalThis.fetch = async () => Response.json({ value: [], '@odata.nextLink': 'https://attacker.invalid/api/data/v9.2/gr_jobs?$skiptoken=x' })
    await assert.rejects(() => fetchUnifiedJobsPage('token', 'all'), /invalid Jobs continuation link/)
})

test('unified runtime fails closed before every remaining direct number mutation', async () => {
    globalThis.fetch = async () => { throw new Error('A blocked number mutation must not reach Dataverse.') }
    await assert.rejects(() => createJob('token', { jobNumber: '145900' }), /cannot be supplied during creation/)
    await assert.rejects(() => createJobsAtomically('token', [{ jobNumber: '145900' }]), /regional allocation system/)
    await assert.rejects(() => allocateJobNumbers('token', [{ job: {}, jobNumber: '145900' }]), /Manual Job number entry is disabled/)
    await assert.rejects(() => allocateSiteCheckJobNumbers('token', []), /Manual Site Check Job number entry is disabled/)
    await assert.rejects(() => clearSiteCheckJobNumber('token', {}), /cannot be cleared or reused/)
    await assert.rejects(() => deleteSiteCheckOccurrence('token', {}, [{ gr_jobnumber: '145900' }], []), /must be retained as history/)
})

test('unified Job creation omits the number field entirely', () => {
    const payload = buildJobCreatePayload({
        jobNumber: '', orderNumber: '', description: 'Staged work', jobType: 122830000,
        status: 122830001, serviceType: 122830000, siteId: id(3),
    })
    assert.equal(Object.hasOwn(payload, 'gr_jobnumber'), false)
    const branchPayload = buildJobCreatePayload({
        jobNumber: '', orderNumber: '', description: 'Christchurch staged work', jobType: 122830000,
        status: 122830001, serviceType: 122830000, siteId: id(3), operatingBranch: 122830003,
    })
    assert.equal(branchPayload.gr_operatingbranch, 122830003)
})

test('Service Coordination creation explicitly stamps managed membership', () => {
    const payload = buildJobCreatePayload({
        jobNumber: '', orderNumber: '', description: 'Managed work', jobType: 122830000,
        status: 122830001, serviceType: 122830000, siteId: id(3), coordinatorManaged: true,
    })
    assert.equal(payload.gr_coordinatormanaged, true)
})

test('unified WOF corrections never submit the Job number field', async () => {
    const requests = []
    globalThis.fetch = async (url, options) => {
        requests.push({ url: String(url), body: options?.body ? JSON.parse(String(options.body)) : undefined })
        return new Response(null, { status: 204 })
    }
    await updateWof('token', {
        jobId: id(20), inspectionId: id(21), jobNumber: '145900', description: 'WOF inspection',
        equipment: { gr_equipmentid: id(22) }, assignmentMode: 'internal', internalInspectorId: id(23),
        registrationNumberSnapshot: 'ABC123', previousWofExpiry: '', inspectionDate: '', newWofExpiry: '',
        result: 122830000, certificateNumber: '', notes: '', scheduledDate: '',
    })
    assert.equal(requests.length, 2)
    assert.equal(Object.hasOwn(requests[0].body, 'gr_jobnumber'), false)
    assert.equal(requests[0].body.gr_description, 'WOF inspection')
})
