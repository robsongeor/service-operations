function dataverseOrigin() {
    try {
        const url = new URL((process.env.DATAVERSE_URL || process.env.VITE_DATAVERSE_URL || '').trim())
        return url.protocol === 'https:' ? url.origin : ''
    } catch {
        return ''
    }
}

async function acquireDataverseApplicationToken({ tenantId, clientId, clientSecret, fetchImpl = fetch }) {
    const origin = dataverseOrigin()
    if (!tenantId || !clientId || !clientSecret || !origin) throw new Error('Server identity is unavailable.')

    const response = await fetchImpl(
        `https://login.microsoftonline.com/${encodeURIComponent(tenantId)}/oauth2/v2.0/token`,
        {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
                grant_type: 'client_credentials',
                client_id: clientId,
                client_secret: clientSecret,
                scope: `${origin}/.default`,
            }),
        },
    )
    if (!response.ok) throw new Error('Server identity could not be authenticated.')
    const body = await response.json()
    if (typeof body.access_token !== 'string' || !body.access_token) throw new Error('Server identity response was invalid.')
    return body.access_token
}

async function getDataverseApplicationToken(options = {}) {
    return acquireDataverseApplicationToken({
        tenantId: (process.env.DATAVERSE_TENANT_ID || '').trim(),
        clientId: (process.env.DATAVERSE_CLIENT_ID || '').trim(),
        clientSecret: (process.env.DATAVERSE_CLIENT_SECRET || '').trim(),
        fetchImpl: options.fetchImpl,
    })
}

async function getGreenTreeDataverseApplicationToken(options = {}) {
    return acquireDataverseApplicationToken({
        tenantId: (process.env.GREENTREE_DATAVERSE_TENANT_ID || '').trim(),
        clientId: (process.env.GREENTREE_DATAVERSE_CLIENT_ID || '').trim(),
        clientSecret: (process.env.GREENTREE_DATAVERSE_CLIENT_SECRET || '').trim(),
        fetchImpl: options.fetchImpl,
    })
}

async function getJobCardMeterDataverseApplicationToken(options = {}) {
    // No fallback to a human, general application or the shared GreenTree automation identity.
    const clientId = (process.env.JOB_CARD_METER_DATAVERSE_CLIENT_ID || '').trim()
    if (!clientId || [process.env.DATAVERSE_CLIENT_ID, process.env.GREENTREE_DATAVERSE_CLIENT_ID]
        .some((other) => other?.trim().toLowerCase() === clientId.toLowerCase())) {
        throw new Error('A dedicated Job Card meter identity is required.')
    }
    return acquireDataverseApplicationToken({
        tenantId: (process.env.JOB_CARD_METER_DATAVERSE_TENANT_ID || '').trim(),
        clientId,
        clientSecret: (process.env.JOB_CARD_METER_DATAVERSE_CLIENT_SECRET || '').trim(),
        fetchImpl: options.fetchImpl,
    })
}

async function getJobCardCompletionDataverseApplicationToken(options = {}) {
    // Completion is a separate authority: never borrow a human, portal, GreenTree,
    // TimeCloud or early meter-writer identity when the dedicated credential is absent.
    const clientId = (process.env.JOB_CARD_COMPLETION_DATAVERSE_CLIENT_ID || '').trim()
    const reservedClientIds = [
        process.env.DATAVERSE_CLIENT_ID,
        process.env.GREENTREE_DATAVERSE_CLIENT_ID,
        process.env.JOB_CARD_METER_DATAVERSE_CLIENT_ID,
        process.env.TIMECLOUD_DATAVERSE_CLIENT_ID,
    ].map((value) => value?.trim().toLowerCase()).filter(Boolean)
    if (!clientId || reservedClientIds.includes(clientId.toLowerCase())) {
        throw new Error('A dedicated Job Card completion identity is required.')
    }
    return acquireDataverseApplicationToken({
        tenantId: (process.env.JOB_CARD_COMPLETION_DATAVERSE_TENANT_ID || '').trim(),
        clientId,
        clientSecret: (process.env.JOB_CARD_COMPLETION_DATAVERSE_CLIENT_SECRET || '').trim(),
        fetchImpl: options.fetchImpl,
    })
}

module.exports = {
    dataverseOrigin,
    getDataverseApplicationToken,
    getGreenTreeDataverseApplicationToken,
    getJobCardMeterDataverseApplicationToken,
    getJobCardCompletionDataverseApplicationToken,
}
