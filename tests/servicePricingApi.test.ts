import assert from 'node:assert/strict'
import test from 'node:test'
import {
    deleteServiceFamily,
    fetchServiceFamilies,
    saveServiceFamily,
} from '../src/alpha/service-pricing/services/servicePricingApi.ts'
import type { ServiceFamily, ServiceFamilyInput } from '../src/alpha/service-pricing/types/servicePricing.types.ts'
import { SERVICE_PRICE_METHODS } from '../src/alpha/service-pricing/types/servicePricing.types.ts'

function savedFamily(etag?: string): ServiceFamily {
    return {
        ...(etag ? { '@odata.etag': etag } : {}),
        gr_servicefamilyid: '11111111-1111-1111-1111-111111111111',
        gr_name: 'Electric counterbalance',
        gr_sortorder: null,
        models: [],
        levels: [],
    }
}

const input: ServiceFamilyInput = {
    id: '11111111-1111-1111-1111-111111111111',
    name: 'Electric counterbalance',
    sortOrder: null,
    applicableModels: [],
    levels: [],
}

test('family loading retains the Dataverse ETag and joins its child collections', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async (request) => {
        const url = String(request)
        if (url.includes('/gr_servicefamilies?')) return Response.json({ value: [{
            '@odata.etag': 'W/"7"',
            gr_servicefamilyid: 'family',
            gr_name: 'Electric counterbalance',
            gr_sortorder: null,
        }] })
        if (url.includes('/gr_servicefamilymodels?')) return Response.json({ value: [{
            gr_servicefamilymodelid: 'model',
            gr_name: 'FB range',
            _gr_servicefamily_value: 'family',
            gr_sortorder: 0,
        }] })
        if (url.includes('/gr_servicelevels?')) return Response.json({ value: [{
            gr_servicelevelid: 'level',
            gr_name: 'A Service',
            _gr_servicefamily_value: 'family',
            gr_customercoverage: null,
            gr_customerexclusions: null,
            gr_pricemethod: SERVICE_PRICE_METHODS.CALCULATED,
            gr_fixedprice: null,
            gr_discountpercent: null,
            gr_sortorder: 0,
        }] })
        if (url.includes('/gr_servicelevelinheritances?')) return Response.json({ value: [] })
        if (url.includes('/gr_servicelevellines?')) return Response.json({ value: [{
            gr_servicelevellineid: 'line',
            gr_name: 'Oil filter',
            _gr_servicelevel_value: 'level',
            _gr_pricingitem_value: 'custom-part',
            gr_description: 'Oil filter',
            gr_quantity: 2,
            gr_unitpriceoverride: 85,
            gr_sortorder: 0,
        }] })
        return new Response('Unexpected request', { status: 500 })
    }
    try {
        const families = await fetchServiceFamilies('token')
        assert.equal(families[0]['@odata.etag'], 'W/"7"')
        assert.equal(families[0].models[0].gr_name, 'FB range')
        assert.equal(families[0].levels[0].lines[0].gr_unitpriceoverride, 85)
    } finally {
        globalThis.fetch = originalFetch
    }
})

export {}

export {}
test('family update and delete condition the parent mutation on its ETag', async () => {
    const originalFetch = globalThis.fetch
    const bodies: string[] = []
    globalThis.fetch = async (_request, options) => {
        const body = String(options?.body ?? '')
        bodies.push(body)
        const operationCount = body.match(/Content-ID:/g)?.length ?? 0
        return new Response(Array.from({ length: operationCount }, () => 'HTTP/1.1 204 No Content').join('\r\n'), { status: 200 })
    }
    try {
        const family = savedFamily('W/"42"')
        await saveServiceFamily('token', input, family)
        await deleteServiceFamily('token', family)
        assert.match(bodies[0], /PATCH \/api\/data\/v9\.2\/gr_servicefamilies\([^)]+\) HTTP\/1\.1\r\nAccept: application\/json\r\nIf-Match: W\/"42"/)
        assert.match(bodies[1], /DELETE \/api\/data\/v9\.2\/gr_servicefamilies\([^)]+\) HTTP\/1\.1\r\nAccept: application\/json\r\nIf-Match: W\/"42"/)
    } finally {
        globalThis.fetch = originalFetch
    }
})
test('new family creation uses one atomic batch without an update precondition', async () => {
    const originalFetch = globalThis.fetch
    let body = ''
    globalThis.fetch = async (_request, options) => {
        body = String(options?.body ?? '')
        return new Response('HTTP/1.1 204 No Content', { status: 200 })
    }
    try {
        await saveServiceFamily('token', { ...input, id: undefined })
        assert.match(body, /POST \/api\/data\/v9\.2\/gr_servicefamilies HTTP\/1\.1/)
        assert.doesNotMatch(body, /If-Match:/)
    } finally {
        globalThis.fetch = originalFetch
    }
})
test('custom-part unit price override is persisted in the service line', async () => {
    const originalFetch = globalThis.fetch
    let body = ''
    globalThis.fetch = async (_request, options) => {
        body = String(options?.body ?? '')
        const operationCount = body.match(/Content-ID:/g)?.length ?? 0
        return new Response(Array.from({ length: operationCount }, () => 'HTTP/1.1 204 No Content').join('\r\n'), { status: 200 })
    }
    try {
        await saveServiceFamily('token', {
            ...input,
            id: undefined,
            applicableModels: ['FG18'],
            levels: [{
                key: 'a',
                name: 'A Service',
                customerCoverage: '',
                customerExclusions: '',
                priceMethod: SERVICE_PRICE_METHODS.CALCULATED,
                fixedPrice: null,
                discountPercent: null,
                sortOrder: 0,
                inheritedLevelKeys: [],
                lines: [{
                    key: 'part',
                    pricingItemId: 'a188e36c-29f5-f111-84ec-7ced8d342e87',
                    description: 'Oil filter',
                    quantity: 2,
                    unitPriceOverride: 85,
                    sortOrder: 0,
                }],
            }],
        })
        assert.match(body, /"gr_unitpriceoverride":85/)
        assert.match(body, /"gr_quantity":2/)
    } finally {
        globalThis.fetch = originalFetch
    }
})
test('existing families without version evidence are never overwritten or deleted', async () => {
    await assert.rejects(() => saveServiceFamily('token', input, savedFamily()), /no version information/i)
    await assert.rejects(() => deleteServiceFamily('token', savedFamily()), /no version information/i)
})
// End of Service Pricing API regression coverage.
test('a Dataverse precondition failure becomes a reload-and-review conflict', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () => new Response('HTTP/1.1 412 Precondition Failed', { status: 200 })
    try {
        await assert.rejects(
            () => saveServiceFamily('token', input, savedFamily('W/"41"')),
            /changed after you opened it.*reload/i,
        )
    } finally {
        globalThis.fetch = originalFetch
    }
})

test('an atomic batch rejection exposes the bounded Dataverse message', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () => new Response(
        'HTTP/1.1 400 Bad Request\r\n{"error":{"message":"Invalid service graph"}}',
        { status: 200 },
    )
    try {
        await assert.rejects(() => saveServiceFamily('token', { ...input, id: undefined }), /Invalid service graph/)
    } finally {
        globalThis.fetch = originalFetch
    }
})

test('a Dataverse permission denial fails loading without returning partial package data', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async (request) => {
        const url = String(request)
        if (url.includes('/gr_servicefamilies?')) {
            return new Response(JSON.stringify({ error: { message: 'Access denied' } }), {
                status: 403,
                headers: { 'Content-Type': 'application/json' },
            })
        }
        return Response.json({ value: [] })
    }
    try {
        await assert.rejects(
            () => fetchServiceFamilies('token'),
            /Failed to load gr_servicefamilies: Access denied/,
        )
    } finally {
        globalThis.fetch = originalFetch
    }
})
