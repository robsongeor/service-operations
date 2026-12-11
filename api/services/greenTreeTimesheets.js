const { createHash } = require('node:crypto')

const DEFAULT_ORIGIN = 'https://webview.liftrucks.co.nz'
const REQUEST_TIMEOUT_MS = 60_000
const PAGE_SIZE = 100
const MAX_PAGES = 50
const EMPLOYEE_CODE_PATTERN = /^[A-Z0-9][A-Z0-9._-]{0,99}$/
const JOB_NUMBER_PATTERN = /^(?=.*\d)[A-Z0-9-]{1,50}$/

function configuredOrigin() {
    const url = new URL((process.env.LIFTTRUCKS_API_ORIGIN || DEFAULT_ORIGIN).trim())
    if (url.protocol !== 'https:') throw new Error('Lift Trucks API origin must use HTTPS.')
    return url.origin
}

function credentials() {
    const username = process.env.LIFTTRUCKS_API_USERNAME
    const password = process.env.LIFTTRUCKS_API_PASSWORD
    const apiKey = process.env.LIFTTRUCKS_API_KEY
    if (!username || !password || !apiKey) throw new Error('Lift Trucks API credentials are not configured.')
    return { username, password, apiKey }
}

function decodeXmlText(value) {
    return String(value || '')
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
        .replace(/&#x([0-9a-f]+);/gi, (_match, code) => String.fromCodePoint(Number.parseInt(code, 16)))
        .replace(/&#([0-9]+);/g, (_match, code) => String.fromCodePoint(Number.parseInt(code, 10)))
        .replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"')
        .replaceAll('&apos;', "'").replaceAll('&amp;', '&').trim()
}

function xmlElementText(xml, name) {
    const match = String(xml).match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'i'))
    return match ? decodeXmlText(match[1]) : ''
}

function xmlElements(xml, name) {
    return [...String(xml).matchAll(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, 'gi'))]
        .map((match) => match[1])
}

function normalizedDate(value) {
    const text = String(value || '').trim()
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return ''
    const parsed = new Date(`${text}T00:00:00Z`)
    return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text ? '' : text
}

function normalizedDateTime(value) {
    const text = String(value || '').trim()
    return Number.isFinite(Date.parse(text)) ? text : ''
}

function normalizedInteger(value) {
    const parsed = Number.parseInt(String(value || ''), 10)
    return Number.isSafeInteger(parsed) ? parsed : null
}

function normalizedHours(value) {
    const parsed = Number(String(value || '').trim())
    return Number.isFinite(parsed) && parsed > 0 && parsed <= 1000 ? parsed : null
}

function sourceKey(...values) {
    return createHash('sha256').update(values.join('|'), 'utf8').digest('hex')
}

function parseGreenTreeTimesheetsXml(xml) {
    return xmlElements(xml, 'JCTimesheet').map((timesheetXml) => {
        const employeeCode = xmlElementText(timesheetXml, 'Employee').trim().toUpperCase()
        const timesheetOid = xmlElementText(timesheetXml, 'OidString').trim()
        const weekEndingDate = normalizedDate(xmlElementText(timesheetXml, 'WeekEndingDate'))
        const modifiedTimeStamp = normalizedDateTime(xmlElementText(timesheetXml, 'ModifiedTimeStamp'))
        const timesheetEdition = normalizedInteger(xmlElementText(timesheetXml, 'Edition'))
        const lineItemsXml = xmlElementText(timesheetXml, 'LineItems')
        const lines = xmlElements(lineItemsXml, 'JCCostLineItem').map((lineXml, index) => {
            const lineOid = xmlElementText(lineXml, 'OidString').trim()
            const jobNumber = xmlElementText(lineXml, 'Job').trim().toUpperCase()
            const workDate = normalizedDate(xmlElementText(lineXml, 'TimeLineDate'))
            const hours = normalizedHours(xmlElementText(lineXml, 'Quantity'))
            const activityCode = xmlElementText(lineXml, 'ActivityCode').trim()
            const workCentre = xmlElementText(lineXml, 'WorkCentre').trim()
            const standardText = xmlElementText(lineXml, 'StandardText').trim()
            const lineEdition = normalizedInteger(xmlElementText(lineXml, 'Edition'))
            const fallbackIdentity = sourceKey(jobNumber, workDate, String(hours ?? ''), activityCode, workCentre, standardText, String(index))
            return {
                sourceKey: sourceKey(employeeCode, timesheetOid, lineOid || fallbackIdentity),
                lineOid,
                jobNumber,
                workDate,
                hours,
                activityCode,
                workCentre,
                standardText,
                lineEdition,
            }
        }).filter((line) => JOB_NUMBER_PATTERN.test(line.jobNumber) && line.workDate && line.hours != null)
        return { employeeCode, timesheetOid, weekEndingDate, modifiedTimeStamp, timesheetEdition, lines }
    }).filter((timesheet) => EMPLOYEE_CODE_PATTERN.test(timesheet.employeeCode) && timesheet.timesheetOid)
}

function parseGreenTreeTimesheetsJson(payload) {
    const envelope = Array.isArray(payload) ? payload[0] : payload
    const rows = Array.isArray(envelope?.JCTimesheets) ? envelope.JCTimesheets
        : Array.isArray(envelope?.JCTimesheet) ? envelope.JCTimesheet
            : Array.isArray(payload) ? payload : []
    return rows.map((row) => {
        const employeeCode = String(row?.Employee || '').trim().toUpperCase()
        const timesheetOid = String(row?.OidString || '').trim()
        const sourceLines = Array.isArray(row?.LineItems?.JCCostLineItem) ? row.LineItems.JCCostLineItem
            : Array.isArray(row?.LineItems) ? row.LineItems : []
        const lines = sourceLines.map((line, index) => {
            const lineOid = String(line?.OidString || '').trim()
            const jobNumber = String(line?.Job || '').trim().toUpperCase()
            const workDate = normalizedDate(line?.TimeLineDate)
            const hours = normalizedHours(line?.Quantity)
            const activityCode = String(line?.ActivityCode || '').trim()
            const workCentre = String(line?.WorkCentre || '').trim()
            const standardText = String(line?.StandardText || '').trim()
            const fallbackIdentity = sourceKey(jobNumber, workDate, String(hours ?? ''), activityCode, workCentre, standardText, String(index))
            return {
                sourceKey: sourceKey(employeeCode, timesheetOid, lineOid || fallbackIdentity),
                lineOid,
                jobNumber,
                workDate,
                hours,
                activityCode,
                workCentre,
                standardText,
                lineEdition: normalizedInteger(line?.Edition),
            }
        }).filter((line) => JOB_NUMBER_PATTERN.test(line.jobNumber) && line.workDate && line.hours != null)
        return {
            employeeCode,
            timesheetOid,
            weekEndingDate: normalizedDate(row?.WeekEndingDate),
            modifiedTimeStamp: normalizedDateTime(row?.ModifiedTimeStamp),
            timesheetEdition: normalizedInteger(row?.Edition),
            lines,
        }
    }).filter((timesheet) => EMPLOYEE_CODE_PATTERN.test(timesheet.employeeCode) && timesheet.timesheetOid)
}

async function fetchGreenTreeTimesheetsModifiedSince(employeeCode, modifiedSince, options = {}) {
    const normalizedEmployee = String(employeeCode || '').trim().toUpperCase()
    if (!EMPLOYEE_CODE_PATTERN.test(normalizedEmployee)) throw new Error('The GreenTree Employee Code is invalid.')
    if (!Number.isFinite(Date.parse(modifiedSince))) throw new Error('The GreenTree timesheet modified-since timestamp is invalid.')
    const { username, password, apiKey } = credentials()
    const pageSize = options.pageSize || PAGE_SIZE
    const maxPages = options.maxPages || MAX_PAGES
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), options.timeoutMs || REQUEST_TIMEOUT_MS)
    const timesheets = new Map()
    try {
        for (let page = 1; page <= maxPages; page += 1) {
            const url = new URL(`/api/01/JCTimesheet/${encodeURIComponent(normalizedEmployee)}`, configuredOrigin())
            url.searchParams.set('modifiedSince', modifiedSince)
            url.searchParams.set('page', String(page))
            url.searchParams.set('pageSize', String(pageSize))
            url.searchParams.set('ApiKey', apiKey)
            const response = await (options.fetchImpl || fetch)(url, {
                headers: {
                    Accept: 'application/xml, application/json',
                    Authorization: `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`,
                },
                signal: controller.signal,
            })
            if (!response.ok) {
                const error = new Error(`GreenTree timesheets for ${normalizedEmployee} could not be loaded.`)
                error.status = response.status
                throw error
            }
            const body = await response.text()
            const pageRows = body.trimStart().startsWith('<')
                ? parseGreenTreeTimesheetsXml(body)
                : parseGreenTreeTimesheetsJson(JSON.parse(body))
            pageRows.forEach((timesheet) => {
                const existing = timesheets.get(timesheet.timesheetOid)
                if (!existing || String(timesheet.modifiedTimeStamp || '') >= String(existing.modifiedTimeStamp || '')) {
                    timesheets.set(timesheet.timesheetOid, timesheet)
                }
            })
            if (pageRows.length < pageSize) return [...timesheets.values()]
        }
        throw new Error(`GreenTree timesheets for ${normalizedEmployee} exceeded the ${maxPages * pageSize} record safety limit.`)
    } finally {
        clearTimeout(timeout)
    }
}

module.exports = {
    fetchGreenTreeTimesheetsModifiedSince,
    parseGreenTreeTimesheetsXml,
    parseGreenTreeTimesheetsJson,
    _test: {
        configuredOrigin,
        credentials,
        decodeXmlText,
        xmlElementText,
        sourceKey,
        EMPLOYEE_CODE_PATTERN,
        JOB_NUMBER_PATTERN,
        PAGE_SIZE,
        MAX_PAGES,
    },
}
