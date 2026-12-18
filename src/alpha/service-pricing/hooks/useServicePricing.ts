import { useCallback, useState } from 'react'
import { useMsal } from '@azure/msal-react'
import { acquireDataverseAccessToken } from '../../../auth/dataverseAuthentication'
import { useActiveMsalAccount } from '../../../auth/useActiveMsalAccount'
import { SERVICE_PRICING_QUERY_KEY } from '../../shared/data/operationalCollectionKeys'
import { useOperationalQuery } from '../../shared/data/useOperationalQuery'
import { deleteServiceFamily, fetchServiceFamilies, saveServiceFamily } from '../services/servicePricingApi'
import type { ServiceFamily, ServiceFamilyInput } from '../types/servicePricing.types'

export function useServicePricing() {
    const { instance } = useMsal()
    const account = useActiveMsalAccount()
    const [isSaving, setIsSaving] = useState(false)
    const [saveError, setSaveError] = useState('')

    const accessToken = useCallback(
        () => acquireDataverseAccessToken(instance, account),
        [account, instance],
    )
    const query = useOperationalQuery<ServiceFamily[]>({
        key: SERVICE_PRICING_QUERY_KEY,
        enabled: Boolean(account),
        staleTimeMs: 20_000,
        cacheTimeMs: 5 * 60_000,
        queryFn: async ({ signal }) => fetchServiceFamilies(await accessToken(), signal),
    })

    const mutate = async <T,>(action: (token: string) => Promise<T>) => {
        setIsSaving(true)
        setSaveError('')
        try {
            const result = await action(await accessToken())
            await query.refetch()
            return result
        } catch (error) {
            setSaveError(error instanceof Error ? error.message : 'The service family could not be saved.')
            throw error
        } finally {
            setIsSaving(false)
        }
    }

    return {
        families: query.data ?? [],
        isLoading: query.data === undefined && (query.status === 'initial' || query.status === 'loading'),
        loadError: query.data === undefined ? query.error?.message ?? '' : '',
        isSaving,
        saveError,
        clearSaveError: () => setSaveError(''),
        reload: query.refetch,
        saveFamily: (family: ServiceFamilyInput, existing?: ServiceFamily) => mutate(
            (token) => saveServiceFamily(token, family, existing),
        ),
        deleteFamily: (family: ServiceFamily) => mutate((token) => deleteServiceFamily(token, family)),
    }
}
