import { getJobTypeLabel } from '../jobs/types/jobType.types.ts'
import type { GreenTreeJobLabour, JobCardQueueItem } from './jobCardReview.types.ts'
import { formatReviewDate, formatReviewTime, queueItemDate } from './jobCardReviewQueueModel.ts'

export const OPEN_JOBS_CSV_COLUMNS = [
    'Job Number',
    'Sent Date',
    'Sent Time',
    'Job Type',
    'Progress',
    'Fleet Number',
    'Equipment',
    'Serial Number',
    'Customer',
    'Site',
    'Work Required',
    'Technician',
    'GreenTree Labour Status',
    'GreenTree Labour Hours',
    'Latest Labour Date',
] as const

function csvCell(value: unknown) {
    const raw = value == null ? '' : String(value)
    const text = /^[=+\-@]/.test(raw) ? `'${raw}` : raw
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

function csvRow(values: readonly unknown[]) {
    return values.map(csvCell).join(',')
}

function labourStatus(labour?: GreenTreeJobLabour) {
    if (labour?.status === 'found') return 'Labour recorded'
    if (labour?.status === 'none') return 'No labour recorded'
    if (labour?.status === 'unmapped') return 'Technician not mapped'
    return 'Labour unavailable'
}

function progress(item: JobCardQueueItem) {
    return 'linkExpired' in item && item.linkExpired ? 'Expired link - resend needed' : 'Awaiting submission'
}

export function openJobsCsvText(items: readonly JobCardQueueItem[]) {
    const rows = items.map((item) => {
        const labour = item.greenTreeLabour
        const found = labour?.status === 'found'
        return csvRow([
            item.jobNumber,
            formatReviewDate(queueItemDate(item)),
            formatReviewTime(queueItemDate(item)),
            getJobTypeLabel(item.jobType),
            progress(item),
            item.fleetNumber,
            item.equipmentDisplayName,
            item.equipmentSerial,
            item.customerName,
            item.siteName,
            item.workRequired,
            item.technicianName,
            labourStatus(labour),
            found ? labour.totalHours : '',
            found && labour.latestWorkDate ? formatReviewDate(labour.latestWorkDate) : '',
        ])
    })

    return `\uFEFF${csvRow(OPEN_JOBS_CSV_COLUMNS)}\r\n${rows.join('\r\n')}${rows.length ? '\r\n' : ''}`
}

function safeFilenamePart(value: string, fallback: string) {
    const withoutControlCharacters = [...value]
        .filter((character) => character.charCodeAt(0) >= 32)
        .join('')
    return withoutControlCharacters
        .trim()
        .replace(/[<>:"/\\|?*]/g, '-')
        .replace(/\s+/g, ' ')
        .replace(/[. ]+$/g, '') || fallback
}

export function openJobsCsvFilename(technicianName: string, date: string) {
    const technician = safeFilenamePart(technicianName, '')
    return `${technician ? `${technician} - ` : ''}Open jobs - ${date}.csv`
}
