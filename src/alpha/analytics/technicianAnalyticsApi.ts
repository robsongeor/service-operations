import { fetchAllDataversePages } from '../shared/dataverse/fetchAllDataversePages.ts'
import { jobNumberBelongsToBook, type JobBookConfig } from '../job-book/jobBookConfig.ts'

const DATAVERSE_URL = import.meta.env?.VITE_DATAVERSE_URL ?? ''
export const TECHNICIAN_ANALYTICS_START_DATE = '2026-10-20'

export type TechnicianLabourLine = Readonly<{
    id: string
    technicianId: string
    technicianName: string
    employeeCode: string
    jobNumber: string
    workDate: string
    hours: number
}>

type GreenTreeTimesheetLineRow = {
    gr_greentreetimesheetlineid: string
    _gr_staff_value?: string | null
    '_gr_staff_value@OData.Community.Display.V1.FormattedValue'?: string | null
    gr_employeecode?: string | null
    gr_jobnumber?: string | null
    gr_workdate?: string | null
    gr_hours?: number | null
}

function dateOnly(value: string | null | undefined) {
    return value?.slice(0, 10) ?? ''
}

export async function fetchTechnicianLabourLines(
    accessToken: string,
    books: readonly JobBookConfig[],
    startDate: string,
    endDate: string,
    signal?: AbortSignal,
) {
    if (!DATAVERSE_URL) throw new Error('Dataverse is not configured.')
    if (endDate < TECHNICIAN_ANALYTICS_START_DATE) return []

    const effectiveStartDate = startDate < TECHNICIAN_ANALYTICS_START_DATE
        ? TECHNICIAN_ANALYTICS_START_DATE
        : startDate
    const select = 'gr_greentreetimesheetlineid,_gr_staff_value,gr_employeecode,gr_jobnumber,gr_workdate,gr_hours'
    const filter = `statecode eq 0 and gr_hours gt 0 and gr_workdate ge ${effectiveStartDate} and gr_workdate le ${endDate}`
    const rows = await fetchAllDataversePages<GreenTreeTimesheetLineRow>(
        `${DATAVERSE_URL}/api/data/v9.2/gr_greentreetimesheetlines?$select=${select}&$filter=${encodeURIComponent(filter)}&$orderby=gr_workdate asc`,
        {
            cache: 'no-store',
            signal,
            headers: {
                Authorization: `Bearer ${accessToken}`,
                Accept: 'application/json',
                Prefer: 'odata.include-annotations="OData.Community.Display.V1.FormattedValue",odata.maxpagesize=5000',
            },
        },
        async (response) => {
            if (!response.ok) throw new Error('Technician GreenTree labour could not be loaded.')
        },
    )

    return rows.flatMap((row): TechnicianLabourLine[] => {
        const jobNumber = row.gr_jobnumber?.trim() ?? ''
        const workDate = dateOnly(row.gr_workdate)
        const technicianId = row._gr_staff_value?.toLowerCase() ?? ''
        const employeeCode = row.gr_employeecode?.trim() ?? ''
        const hours = Number(row.gr_hours ?? 0)
        if (!jobNumber || !workDate || !technicianId || !Number.isFinite(hours) || hours <= 0) return []
        if (!books.some((book) => jobNumberBelongsToBook(jobNumber, book))) return []
        return [{
            id: row.gr_greentreetimesheetlineid.toLowerCase(),
            technicianId,
            technicianName: row['_gr_staff_value@OData.Community.Display.V1.FormattedValue']?.trim() || employeeCode || 'Technician unavailable',
            employeeCode,
            jobNumber,
            workDate,
            hours,
        }]
    })
}
