import { fetchAllDataversePages } from '../shared/dataverse/fetchAllDataversePages.ts'
import { UNIFIED_JOB_RUNTIME } from '../jobs/domain/unifiedJobWorkflow.ts'
import type { JobType } from '../jobs/types/jobType.types.ts'
import {
    jobNumberBelongsToBook,
    managedJobNumberFilter,
    type JobBookConfig,
    type JobBookKey,
} from '../job-book/jobBookConfig.ts'
import { createdOnRangeFilter } from '../job-book/jobBookDateFilters.ts'

const DATAVERSE_URL = import.meta.env?.VITE_DATAVERSE_URL ?? ''
const VOID_STAGE = 122830003

export type JobBookAnalyticsRecord = Readonly<{
    id: string
    book: JobBookKey
    jobNumber: string
    date: string
    description: string
    jobType: JobType | 'unset'
    void: boolean
}>

export function mergeJobBookAnalyticsRecords(groups: readonly (readonly JobBookAnalyticsRecord[])[]) {
    const records = new Map<string, JobBookAnalyticsRecord>()
    for (const record of groups.flat()) {
        const current = records.get(record.id)
        records.set(record.id, current
            ? {
                ...current,
                ...record,
                description: record.description || current.description,
                jobType: record.jobType === 'unset' ? current.jobType : record.jobType,
                void: current.void || record.void,
            }
            : record)
    }
    return [...records.values()].sort((left, right) => right.date.localeCompare(left.date) || right.jobNumber.localeCompare(left.jobNumber, undefined, { numeric: true }))
}

type AnalyticsJobRow = {
    gr_jobid: string
    createdon: string
    gr_jobnumber: string | null
    gr_description: string | null
    gr_jobtype?: JobType | null
    gr_registrationvoid?: boolean | null
}

type AnalyticsLedgerRow = {
    createdon: string
    gr_jobnumber: string
    gr_description: string | null
    gr_stage: number
    _gr_registeredjob_value?: string | null
    _gr_promotedjob_value?: string | null
    [key: string]: unknown
}

function localDate(isoDate: string) {
    return new Date(isoDate).toLocaleDateString('en-CA', { timeZone: 'Pacific/Auckland' })
}

async function fetchManagedRecords(
    accessToken: string,
    book: JobBookConfig,
    dateFilter: string,
    signal?: AbortSignal,
) {
    const filter = `${managedJobNumberFilter(book)} and ${dateFilter}`
    const select = `gr_jobid,createdon,gr_jobnumber,gr_description,gr_jobtype${UNIFIED_JOB_RUNTIME ? ',gr_registrationvoid' : ''}`
    const rows = await fetchAllDataversePages<AnalyticsJobRow>(
        `${DATAVERSE_URL}/api/data/v9.2/gr_jobs?$select=${select}&$filter=${encodeURIComponent(filter)}&$orderby=createdon asc`,
        {
            cache: 'no-store', signal,
            headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json', Prefer: 'odata.maxpagesize=5000' },
        },
        async (response) => {
            if (!response.ok) throw new Error(`${book.label} Job Book Jobs could not be loaded.`)
        },
    )
    return rows
        .filter((row) => row.gr_jobnumber && jobNumberBelongsToBook(row.gr_jobnumber, book))
        .map((row): JobBookAnalyticsRecord => ({
            id: `job:${row.gr_jobid.toLowerCase()}`,
            book: book.key,
            jobNumber: row.gr_jobnumber?.trim() ?? '',
            date: localDate(row.createdon),
            description: row.gr_description?.trim() ?? '',
            jobType: row.gr_jobtype ?? 'unset',
            void: Boolean(row.gr_registrationvoid),
        }))
}

async function fetchLedgerRecords(
    accessToken: string,
    book: JobBookConfig,
    dateFilter: string,
    signal?: AbortSignal,
) {
    const lookupSelect = UNIFIED_JOB_RUNTIME ? ',_gr_registeredjob_value' : ''
    const select = `${book.idField},createdon,gr_jobnumber,gr_description,gr_stage,_gr_promotedjob_value${lookupSelect}`
    const rows = await fetchAllDataversePages<AnalyticsLedgerRow>(
        `${DATAVERSE_URL}/api/data/v9.2/${book.tableSetName}?$select=${select}&$filter=${encodeURIComponent(dateFilter)}&$orderby=createdon asc`,
        {
            cache: 'no-store', signal,
            headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json', Prefer: 'odata.maxpagesize=5000' },
        },
        async (response) => {
            if (!response.ok) throw new Error(`${book.label} Job Book ledger could not be loaded.`)
        },
    )
    return rows.map((row): JobBookAnalyticsRecord => {
        const linkedJobId = row._gr_registeredjob_value || row._gr_promotedjob_value
        const ledgerId = String(row[book.idField] ?? row.gr_jobnumber)
        return {
            id: linkedJobId ? `job:${linkedJobId.toLowerCase()}` : `ledger:${book.key}:${ledgerId.toLowerCase()}`,
            book: book.key,
            jobNumber: row.gr_jobnumber?.trim() ?? '',
            date: localDate(row.createdon),
            description: row.gr_description?.trim() ?? '',
            jobType: 'unset',
            void: row.gr_stage === VOID_STAGE,
        }
    })
}

export async function fetchJobBookAnalytics(
    accessToken: string,
    books: readonly JobBookConfig[],
    startDate: string,
    endDate: string,
    signal?: AbortSignal,
) {
    if (!DATAVERSE_URL) throw new Error('Dataverse is not configured.')
    const dateFilter = createdOnRangeFilter(startDate, endDate)
    const results = await Promise.all(books.flatMap((book) => [
        fetchLedgerRecords(accessToken, book, dateFilter, signal),
        fetchManagedRecords(accessToken, book, dateFilter, signal),
    ]))
    return mergeJobBookAnalyticsRecords(results)
}
