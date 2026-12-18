import { useCallback, useEffect, useState } from 'react'
import { useMsal } from '@azure/msal-react'
import { useActiveMsalAccount } from '../../../auth/useActiveMsalAccount'
import { acquireDataverseAccessToken } from '../../../auth/dataverseAuthentication'
import { fetchEquipment } from '../../jobs/services/equipmentApi'
import type { Equipment } from '../../jobs/types/equipment.types'
import type { RegoRenewalInput } from '../types/rego.types'
import { updateEquipmentRego } from '../services/regoApi'

export function useRego() {
    const { instance } = useMsal()
    const account = useActiveMsalAccount()
    const [equipment, setEquipment] = useState<Equipment[]>([])
    const [loading, setLoading] = useState(true)
    const [error, setError] = useState('')

    const token = useCallback(() => acquireDataverseAccessToken(instance, account), [account, instance])
    const reload = useCallback(async () => {
        if (!account) { setLoading(false); return }
        setLoading(true); setError('')
        try {
            setEquipment(await fetchEquipment(await token(), { forceRefresh: true }))
        } catch (caught) {
            setError(caught instanceof Error ? caught.message : 'The REGO register could not be loaded.')
        } finally {
            setLoading(false)
        }
    }, [account, token])

    useEffect(() => {
        const timer = window.setTimeout(() => { void reload() }, 0)
        return () => window.clearTimeout(timer)
    }, [reload])

    const saveRenewal = useCallback(async (record: Equipment, input: RegoRenewalInput) => {
        const updated = await updateEquipmentRego(await token(), record, input)
        setEquipment((current) => current.map((item) => item.gr_equipmentid === updated.gr_equipmentid ? updated : item))
        return updated
    }, [token])

    return { equipment, loading, error, reload, saveRenewal }
}
