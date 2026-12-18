import { fetchAllDataversePages } from '../shared/dataverse/fetchAllDataversePages'
import type { Job } from '../jobs/types/job.types'
import { JOB_TYPES } from '../jobs/types/jobType.types'

const DATAVERSE_URL = import.meta.env.VITE_DATAVERSE_URL ?? ''
const SERVICING_JOB_SELECT = 'gr_jobid,createdon,gr_jobnumber,gr_status,gr_description,gr_jobtype,gr_registrationvoid,gr_hourmeter,gr_hourmeterreadingtype,gr_hourmeterrecordeddate,gr_hourmeterapprovalreference,gr_completeddate,gr_servicetype'
const SERVICING_JOB_EXPAND = 'gr_Equipment($select=gr_equipmentid)'

export async function fetchServicingJobs(accessToken: string, signal?: AbortSignal): Promise<Job[]> {
    if (!DATAVERSE_URL) throw new Error('Dataverse is not configured.')
    const filter = `_gr_equipment_value ne null and (gr_jobtype eq ${JOB_TYPES.SERVICE} or gr_hourmeter ne null)`
    return fetchAllDataversePages<Job>(
        `${DATAVERSE_URL}/api/data/v9.2/gr_jobs?$select=${SERVICING_JOB_SELECT}&$expand=${SERVICING_JOB_EXPAND}&$filter=${encodeURIComponent(filter)}&$orderby=createdon desc`,
        {
            cache: 'no-store',
            signal,
            headers: {
                Authorization: `Bearer ${accessToken}`,
                Accept: 'application/json',
                'Cache-Control': 'no-cache',
                Prefer: 'odata.maxpagesize=5000',
            },
        },
        async (response) => {
            if (!response.ok) throw new Error('Servicing Job history could not be loaded.')
        },
    )
}
