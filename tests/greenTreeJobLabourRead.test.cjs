const test = require('node:test')
const assert = require('node:assert/strict')
const { enrichGreenTreeJobLabour, enrichGreenTreeJobLabourSafely } = require('../api/services/greenTreeJobLabourRead')

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

test('Job Card labour is matched by Staff ID and Job number, not technician display name', async () => {
    const calls = []
    const fetchImpl = async (input, options) => {
        const url = new URL(String(input))
        calls.push({ url, options })
        if (url.pathname.endsWith('/gr_mechanics')) return Response.json({ value: [
            { gr_mechanicid: id(1), gr_greentreeemployeecode: 'ANDREWS' },
            { gr_mechanicid: id(2), gr_greentreeemployeecode: 'BROWN' },
        ] })
        if (url.pathname.endsWith('/gr_greentreejoblabours')) return Response.json({ value: [{
            _gr_staff_value: id(1), gr_jobnumber: '148560', gr_totalhours: 3.75, gr_linecount: 2,
            gr_firstworkdate: '2026-12-08', gr_latestworkdate: '2026-12-10',
            gr_haslabour: true, gr_lastsynchronisedon: '2026-12-11T08:34:52Z',
        }] })
        return Response.json({ value: [] })
    }
    const result = await enrichGreenTreeJobLabour({
        origin: 'https://example.crm.dynamics.com', authorization: 'Bearer reviewer', fetchImpl,
        items: [
            { reviewId: 'one', jobNumber: '148560', technicianId: id(1), technicianName: 'Same name' },
            { reviewId: 'two', jobNumber: '148560', technicianId: id(2), technicianName: 'Same name' },
            { reviewId: 'three', jobNumber: '148560', technicianName: 'Same name' },
        ],
    })
    assert.deepEqual(result.map((item) => item.greenTreeLabour.status), ['found', 'none', 'unmapped'])
    assert.equal(result[0].greenTreeLabour.totalHours, 3.75)
    assert.equal(result[0].greenTreeLabour.latestWorkDate, '2026-12-10')
    assert.match(calls[0].url.searchParams.get('$filter'), new RegExp(id(1)))
    assert.match(calls[1].url.searchParams.get('$filter'), /gr_jobnumber eq '148560'/)
    assert.ok(calls.every((call) => call.options.headers.Authorization === 'Bearer reviewer'))
})

test('a supplementary Dataverse failure marks labour unavailable without hiding Job Cards', async () => {
    const items = [{ reviewId: 'one', jobNumber: '148560', technicianId: id(1) }]
    const result = await enrichGreenTreeJobLabourSafely({
        origin: 'https://example.crm.dynamics.com', authorization: 'Bearer reviewer', items,
        fetchImpl: async () => { throw new Error('private Dataverse detail') },
    })
    assert.equal(result.length, 1)
    assert.equal(result[0].reviewId, 'one')
    assert.deepEqual(result[0].greenTreeLabour, { status: 'unavailable' })
})
