import type { GreenTreeJobLabour } from './jobCardReview.types'

const nzDate = new Intl.DateTimeFormat('en-NZ', { timeZone: 'Pacific/Auckland', day: '2-digit', month: '2-digit', year: 'numeric' })

function formatDate(value?: string) {
    if (!value) return ''
    const date = new Date(`${value}T00:00:00+13:00`)
    return Number.isNaN(date.getTime()) ? '' : nzDate.format(date)
}

export default function GreenTreeLabourStatus({ labour, compact = false }: { labour?: GreenTreeJobLabour; compact?: boolean }) {
    const status = labour?.status || 'unavailable'
    if (status === 'found') {
        const latest = formatDate(labour?.latestWorkDate)
        return <div className={`review-greentree-labour found${compact ? ' compact' : ''}`} title="Labour posted in GreenTree for this technician and Job">
            <strong>{Number(labour?.totalHours || 0).toLocaleString('en-NZ', { maximumFractionDigits: 2 })} h</strong>
            <small>{latest ? `Latest ${latest}` : `${labour?.lineCount || 0} labour ${labour?.lineCount === 1 ? 'entry' : 'entries'}`}</small>
        </div>
    }
    const copy = status === 'none'
        ? ['No labour', 'Nothing posted by this technician']
        : status === 'unmapped'
            ? ['Not mapped', 'Check the Staff GreenTree match']
            : ['Unavailable', 'Refresh to check again']
    return <div className={`review-greentree-labour ${status}${compact ? ' compact' : ''}`} title={copy[1]}>
        <strong>{copy[0]}</strong><small>{copy[1]}</small>
    </div>
}
