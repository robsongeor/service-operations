const { createHash, timingSafeEqual } = require('node:crypto')
const { getGreenTreeDataverseApplicationToken } = require('../services/dataverseApplicationToken')
const { synchronizeGreenTreeTimesheets } = require('../services/greenTreeTimesheetSync')

function response(status, body, headers = {}) {
    return { status, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers }, body: JSON.stringify(body) }
}

function requestHeader(request, name) {
    const target = name.toLowerCase()
    return String(Object.entries(request.headers || {}).find(([key]) => key.toLowerCase() === target)?.[1] || '').trim()
}

function secretsMatch(received, expected) {
    if (!received || !expected) return false
    return timingSafeEqual(createHash('sha256').update(received).digest(), createHash('sha256').update(expected).digest())
}

function dataverseOrigin() {
    try {
        const url = new URL(String(process.env.DATAVERSE_URL || process.env.VITE_DATAVERSE_URL || '').trim())
        return url.protocol === 'https:' ? url.origin : ''
    } catch { return '' }
}

async function handler(context, request, options = {}) {
    if (request.method !== 'POST') {
        context.res = response(405, { error: 'Method not allowed.' }, { Allow: 'POST' })
        return
    }
    if (process.env.GREENTREE_TIMESHEET_SYNC_ENABLED !== 'true') {
        context.res = response(503, { error: 'GreenTree timesheet synchronization is not enabled.' })
        return
    }
    if (request.body?.mode !== 'scheduled' || !secretsMatch(
        requestHeader(request, 'x-greentree-sync-secret'),
        String(process.env.GREENTREE_SYNC_SECRET || '').trim(),
    )) {
        context.res = response(401, { error: 'Scheduler authentication is required.' }, { 'WWW-Authenticate': 'Bearer' })
        return
    }
    const origin = dataverseOrigin()
    if (!origin) {
        context.res = response(503, { error: 'Dataverse is not configured.' })
        return
    }
    try {
        const token = await (options.getToken || getGreenTreeDataverseApplicationToken)()
        const result = await (options.synchronize || synchronizeGreenTreeTimesheets)({
            dataverseOrigin: origin,
            authorization: `Bearer ${token}`,
            concurrency: 3,
        })
        context.res = response(result.failed ? 207 : 200, { checkedAt: new Date().toISOString(), ...result })
    } catch (error) {
        context.res = response(502, { error: error instanceof Error ? error.message : 'GreenTree timesheet synchronization failed.' })
    }
}

module.exports = (context, request) => handler(context, request)
module.exports._test = { handler, requestHeader, secretsMatch, dataverseOrigin }
