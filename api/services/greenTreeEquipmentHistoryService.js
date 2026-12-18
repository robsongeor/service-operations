const { authenticateOwner } = require('./workshopAssistantService')

const DEFAULT_ORIGIN = 'https://webview.liftrucks.co.nz'
const REQUEST_TIMEOUT_MS = 30_000
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024
const EQUIPMENT_CODE = /^[A-Za-z0-9._-]{1,100}$/
const SMR_PATTERN = /\bSMR\b(?:\s+(?:reading|meter))?\s*(?:(?:is|was|of)\s*)?(?:[:=#-]\s*)?([0-9]{1,3}(?:,[0-9]{3})+|[0-9]{1,9})(?:\.([0-9]+))?\s*(?:hours?|hrs?|hr|h)?\b/gi

function jsonResponse(status, body, headers = {}) {
    return {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'private, no-store',
            ...headers,
        },
        body: JSON.stringify(body),
    }
}

function decodeXmlText(value) {
    return String(value || '')
        .replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1')
        .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCodePoint(Number.parseInt(code, 16)))
        .replace(/&#([0-9]+);/g, (_match, code) => String.fromCodePoint(Number.parseInt(code, 10)))
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&quot;', '"')
        .replaceAll('&apos;', "'")
        .replaceAll('&amp;', '&')
        .replace(/\r\n?/g, '\n')
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim()
}

function xmlElementText(block, name) {
    const match = String(block || '').match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'i'))
    return match ? decodeXmlText(match[1]) : ''
}

function nestedJobBlocks(xml) {
    const source = String(xml || '')
    const tags = [...source.matchAll(/<\/?JCJob(?:\s[^>]*)?>/gi)]
    const stack = []
    const blocks = []
    for (const tag of tags) {
        const index = tag.index ?? 0
        if (!tag[0].startsWith('</')) {
            stack.push({ index, depth: stack.length })
            continue
        }
        const opened = stack.pop()
        if (!opened || opened.depth === 0) continue
        blocks.push({ index: opened.index, value: source.slice(opened.index, index + tag[0].length) })
    }
    return blocks.sort((left, right) => left.index - right.index).map((item) => item.value)
}

function dateOnly(value) {
    const text = String(value || '').trim()
    const iso = text.match(/^(\d{4}-\d{2}-\d{2})/)
    if (iso) return iso[1]
    const slash = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/)
    return slash ? `${slash[3]}-${slash[2].padStart(2, '0')}-${slash[1].padStart(2, '0')}` : null
}

function extractSmr(story) {
    const matches = []
    SMR_PATTERN.lastIndex = 0
    for (const match of String(story || '').matchAll(SMR_PATTERN)) {
        const integerPart = match[1].replaceAll(',', '')
        const decimalPart = match[2] || ''
        const value = Number(decimalPart ? `${integerPart}.${decimalPart}` : integerPart)
        matches.push({ value, whole: Number.isSafeInteger(value) && value >= 0 })
    }
    const wholeValues = [...new Set(matches.filter((match) => match.whole).map((match) => match.value))]
    const exact = matches.length > 0 && matches.every((match) => match.whole) && wholeValues.length === 1
    return {
        smr: exact ? wholeValues[0] : null,
        smrStatus: matches.length === 0 ? 'missing' : exact ? 'exact' : 'ambiguous',
    }
}

function parseGreenTreeEquipmentHistory(xml, requestedEquipmentCode = '') {
    const source = String(xml || '')
    const rootEquipmentCode = xmlElementText(source, 'Code') || requestedEquipmentCode
    const jobs = nestedJobBlocks(source).map((block) => {
        const story = xmlElementText(block, 'ActualText')
        const extracted = extractSmr(story)
        return {
            jobNumber: xmlElementText(block, 'Code'),
            name: xmlElementText(block, 'Name'),
            date: dateOnly(xmlElementText(block, 'CompleteDate')),
            story,
            ...extracted,
        }
    }).filter((job) => job.jobNumber).sort((left, right) =>
        String(right.date || '').localeCompare(String(left.date || ''))
        || right.jobNumber.localeCompare(left.jobNumber, undefined, { numeric: true }))
    return { equipmentCode: rootEquipmentCode, jobs }
}

function connectionConfiguration() {
    const originValue = String(process.env.LIFTTRUCKS_API_ORIGIN || DEFAULT_ORIGIN).trim()
    const username = String(process.env.LIFTTRUCKS_API_USERNAME || '').trim()
    const password = String(process.env.LIFTTRUCKS_API_PASSWORD || '').trim()
    const apiKey = String(process.env.LIFTTRUCKS_API_KEY || '').trim()
    let origin = ''
    try {
        const parsed = new URL(originValue)
        if (parsed.protocol === 'https:') origin = parsed.origin
    } catch { /* handled below */ }
    return origin && username && password && apiKey ? { origin, username, password, apiKey } : null
}

async function fetchGreenTreeEquipmentHistory(equipmentCode, fetchImpl = fetch) {
    const configuration = connectionConfiguration()
    if (!configuration) {
        const error = new Error('GreenTree connection settings are unavailable.')
        error.code = 'CONFIGURATION'
        throw error
    }
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    try {
        const upstreamUrl = new URL(`/api/01/JCJob/${encodeURIComponent(equipmentCode)}`, configuration.origin)
        upstreamUrl.searchParams.set('includeSubJobs', 'true')
        upstreamUrl.searchParams.set('ApiKey', configuration.apiKey)
        const response = await fetchImpl(upstreamUrl, {
            redirect: 'error',
            signal: controller.signal,
            headers: {
                Accept: 'application/xml',
                Authorization: `Basic ${Buffer.from(`${configuration.username}:${configuration.password}`).toString('base64')}`,
            },
        })
        if (response.status === 404) return null
        if (!response.ok) {
            const error = new Error('GreenTree could not complete the Equipment lookup.')
            error.code = 'UPSTREAM'
            throw error
        }
        const declaredLength = Number(response.headers.get('content-length') || 0)
        if (declaredLength > MAX_RESPONSE_BYTES) {
            const error = new Error('GreenTree returned too much Equipment history.')
            error.code = 'TOO_LARGE'
            throw error
        }
        const xml = await response.text()
        if (Buffer.byteLength(xml, 'utf8') > MAX_RESPONSE_BYTES) {
            const error = new Error('GreenTree returned too much Equipment history.')
            error.code = 'TOO_LARGE'
            throw error
        }
        return parseGreenTreeEquipmentHistory(xml, equipmentCode)
    } finally {
        clearTimeout(timeout)
    }
}

async function handleGreenTreeEquipmentHistory(request, fetchImpl = fetch) {
    if (request.method !== 'GET') return jsonResponse(405, { error: 'Method not allowed.' }, { Allow: 'GET' })
    const owner = await authenticateOwner(request, fetchImpl)
    if (owner.error) return owner.error
    const equipmentCode = String(request.query?.equipmentCode || '').trim()
    if (!EQUIPMENT_CODE.test(equipmentCode)) return jsonResponse(400, { error: 'A valid Equipment fleet number is required.' })
    try {
        const result = await fetchGreenTreeEquipmentHistory(equipmentCode, fetchImpl)
        if (!result) return jsonResponse(404, { error: 'No matching GreenTree Equipment record was found.' })
        return jsonResponse(200, result)
    } catch (error) {
        if (error?.name === 'AbortError') return jsonResponse(504, { error: 'The GreenTree Equipment lookup timed out.' })
        if (error?.code === 'CONFIGURATION') return jsonResponse(503, { error: 'The GreenTree Equipment lookup is not configured.' })
        return jsonResponse(502, { error: 'The GreenTree Equipment history could not be loaded.' })
    }
}

module.exports = {
    handleGreenTreeEquipmentHistory,
    jsonResponse,
    _test: {
        dateOnly,
        decodeXmlText,
        extractSmr,
        nestedJobBlocks,
        parseGreenTreeEquipmentHistory,
    },
}
