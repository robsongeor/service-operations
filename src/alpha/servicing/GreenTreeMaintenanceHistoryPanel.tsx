import { useEffect, useState } from 'react'
import { useMsal } from '@azure/msal-react'
import { acquireDataverseAccessToken } from '../../auth/dataverseAuthentication'
import { useActiveMsalAccount } from '../../auth/useActiveMsalAccount'
import {
    fetchGreenTreeEquipmentHistory,
    resolveGreenTreeServiceBaseline,
    resolveLatestGreenTreeHourMeter,
    type GreenTreeEquipmentHistory,
    type GreenTreeHourMeterFallback,
    type GreenTreeServiceBaselineCandidate,
} from './greenTreeEquipmentHistoryApi'
import { SERVICE_TYPES, type PlannedServiceType } from '../equipment/servicePlans/equipmentServicePlan.types'
import './GreenTreeMaintenanceHistoryPanel.css'

type Props = {
    equipmentCode: string
    serviceTypes: readonly PlannedServiceType[]
    onLatestHourMeter?: (reading: GreenTreeHourMeterFallback | null) => void
    onApplyServiceBaseline?: (selection: GreenTreeServiceBaselineCandidate) => void
}

function formatDate(value: string | null) {
    if (!value) return 'No completion date'
    const date = new Date(`${value}T12:00:00Z`)
    return Number.isNaN(date.getTime())
        ? value
        : new Intl.DateTimeFormat('en-NZ', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Pacific/Auckland' }).format(date)
}

export default function GreenTreeMaintenanceHistoryPanel({ equipmentCode, serviceTypes, onLatestHourMeter, onApplyServiceBaseline }: Props) {
    const { instance } = useMsal()
    const account = useActiveMsalAccount()
    const [history, setHistory] = useState<GreenTreeEquipmentHistory | null>(null)
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)
    const [refresh, setRefresh] = useState(0)

    const applyServiceBaseline = (job: GreenTreeEquipmentHistory['jobs'][number], serviceType: PlannedServiceType) => {
        const selection = resolveGreenTreeServiceBaseline(job, serviceType)
        if (selection) onApplyServiceBaseline?.(selection)
    }

    useEffect(() => {
        const controller = new AbortController()
        const normalizedEquipmentCode = equipmentCode.trim()
        void Promise.resolve().then(async () => {
            if (controller.signal.aborted) return
            setHistory(null)
            setError('')
            onLatestHourMeter?.(null)
            setLoading(Boolean(normalizedEquipmentCode))
            if (!normalizedEquipmentCode) return
            try {
                const token = await acquireDataverseAccessToken(instance, account)
                const result = await fetchGreenTreeEquipmentHistory(token, normalizedEquipmentCode, controller.signal)
                if (!controller.signal.aborted) {
                    setHistory(result)
                    onLatestHourMeter?.(resolveLatestGreenTreeHourMeter(result))
                }
            } catch (reason: unknown) {
                if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'The GreenTree Equipment history could not be loaded.')
            } finally {
                if (!controller.signal.aborted) setLoading(false)
            }
        })
        return () => controller.abort()
    }, [account, equipmentCode, instance, onLatestHourMeter, refresh])

    return <section className="greentree-maintenance-history" aria-label="GreenTree equipment history">
        <header>
            <div><span>Private GreenTree lookup</span><h3>Historical job stories</h3></div>
            <button type="button" disabled={loading || !equipmentCode.trim()} onClick={() => setRefresh((value) => value + 1)}>{loading ? 'Loading…' : 'Refresh'}</button>
        </header>
        <p className="greentree-maintenance-intro">{onApplyServiceBaseline
            ? 'Read-only evidence for setting a historical service baseline. Nothing here updates Dataverse automatically.'
            : 'Read-only GreenTree job history. Nothing here updates Dataverse automatically.'}</p>
        {!equipmentCode.trim() && <div className="greentree-maintenance-state">This Equipment needs a GT Equipment No. before its history can be looked up.</div>}
        {loading && <div className="greentree-maintenance-state" role="status">Loading GreenTree jobs for {equipmentCode}…</div>}
        {error && <div className="greentree-maintenance-state error" role="alert"><p>{error}</p><button type="button" onClick={() => setRefresh((value) => value + 1)}>Try again</button></div>}
        {!loading && !error && history && <>
            <div className="greentree-maintenance-summary"><strong>{history.jobs.length}</strong><span>historical {history.jobs.length === 1 ? 'job' : 'jobs'} found for {history.equipmentCode}</span></div>
            {history.jobs.length === 0
                ? <div className="greentree-maintenance-state">No GreenTree subjobs were returned for this Equipment.</div>
                : <div className="greentree-maintenance-list">{history.jobs.map((job) => <article key={job.jobNumber}>
                    <header><strong>Job {job.jobNumber}</strong><time dateTime={job.date ?? undefined}>{formatDate(job.date)}</time></header>
                    <p className="greentree-maintenance-job-name">{job.name || 'No GreenTree job title recorded.'}</p>
                    <p className="greentree-maintenance-job-story">{job.story || 'No job story recorded.'}</p>
                    <footer>
                        <div className="greentree-maintenance-smr">{job.smrStatus === 'exact'
                            ? <strong className="exact">SMR {job.smr!.toLocaleString('en-NZ')} h</strong>
                            : job.smrStatus === 'ambiguous'
                                ? <strong className="ambiguous">SMR needs review · baseline will use 0 h</strong>
                                : <span>No SMR found · baseline will use 0 h</span>}</div>
                        {onApplyServiceBaseline && <div className="greentree-maintenance-job-actions">
                            {serviceTypes.map((serviceType) => {
                                const label = serviceType === SERVICE_TYPES.A ? 'A' : serviceType === SERVICE_TYPES.B ? 'B' : 'C'
                                return <button key={serviceType} type="button" disabled={!job.date} title={job.date ? `Copy this job date and SMR into the ${label} Service baseline` : 'A completion date is required'} onClick={() => applyServiceBaseline(job, serviceType)}>Use for {label} Service</button>
                            })}
                        </div>}
                    </footer>
                </article>)}</div>}
        </>}
    </section>
}
