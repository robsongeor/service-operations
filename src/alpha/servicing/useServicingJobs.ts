import { useCallback } from 'react'
import { useMsal } from '@azure/msal-react'
import { useActiveMsalAccount } from '../../auth/useActiveMsalAccount'
import { acquireDataverseAccessToken } from '../../auth/dataverseAuthentication'
import { useOperationalQuery } from '../shared/data/useOperationalQuery'
import type { Job } from '../jobs/types/job.types'
import { fetchServicingJobs } from './servicingApi'

const EMPTY_SERVICING_JOBS: Job[] = []
export const SERVICING_JOBS_QUERY_KEY = ['servicing', 'job-history-v1'] as const

export function useServicingJobs() {
    const { instance } = useMsal()
    const account = useActiveMsalAccount()
    const queryFn = useCallback(async ({ signal }: { signal: AbortSignal }) => (
        fetchServicingJobs(await acquireDataverseAccessToken(instance, account), signal)
    ), [account, instance])
    const query = useOperationalQuery<Job[]>({
        key: SERVICING_JOBS_QUERY_KEY,
        enabled: Boolean(account),
        queryFn,
        staleTimeMs: 30_000,
        cacheTimeMs: 2 * 60_000,
    })
    return {
        jobs: query.data ?? EMPTY_SERVICING_JOBS,
        isLoading: query.data === undefined && (query.status === 'initial' || query.status === 'loading'),
        error: query.data === undefined ? query.error?.message ?? '' : '',
        refetch: query.refetch,
    }
}
