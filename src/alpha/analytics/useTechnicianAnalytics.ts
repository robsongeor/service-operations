import { useCallback, useMemo } from 'react'
import { useMsal } from '@azure/msal-react'
import { acquireDataverseAccessToken } from '../../auth/dataverseAuthentication'
import { useActiveMsalAccount } from '../../auth/useActiveMsalAccount'
import { useOperationalQuery } from '../shared/data/useOperationalQuery'
import type { JobBookConfig } from '../job-book/jobBookConfig.ts'
import { fetchTechnicianLabourLines } from './technicianAnalyticsApi.ts'

export function useTechnicianAnalytics(
    books: readonly JobBookConfig[],
    startDate: string,
    endDate: string,
    enabled = true,
) {
    const { instance } = useMsal()
    const account = useActiveMsalAccount()
    const bookKey = useMemo(() => books.map((book) => book.key).sort().join(','), [books])
    const getToken = useCallback(
        () => acquireDataverseAccessToken(instance, account),
        [account, instance],
    )
    const query = useOperationalQuery({
        key: ['technician-analytics', bookKey, startDate, endDate, 'v1'],
        enabled: Boolean(enabled && account && books.length && startDate && endDate),
        staleTimeMs: 60_000,
        cacheTimeMs: 5 * 60_000,
        queryFn: async ({ signal }) => fetchTechnicianLabourLines(await getToken(), books, startDate, endDate, signal),
    })
    return {
        lines: query.data ?? [],
        isLoading: enabled && (query.status === 'initial' || query.status === 'loading'),
        isRefreshing: query.status === 'refreshing',
        error: query.error?.message ?? '',
        refetch: query.refetch,
    }
}
